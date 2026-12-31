/**
 * Keeps duplicates out of the library: tracks with the same title, artist, album and duration as
 * another.
 *
 * Few MP3s say how long they are, so a file that's otherwise the same as another track is held back
 * until the folders have been read, and then measured.  By then a file that's been moved has gone
 * from where it was, so it isn't taken for a duplicate of itself.
 */
Continua.LibraryDuplicates = (() => {

    "use strict";

    const Contents = Continua.LibraryContents;

    // The most seconds that the durations of duplicates differ by, as the same recording's vary a
    // little by format.
    const DURATION_TOLERANCE = 1;

    const SETTING = "duplicateTracks";

    // What a track's file says of it.
    const TAG_FIELDS = [
        "title", "artist", "albumArtist", "album", "genre", "year", "trackNumber", "tagBpm",
        "duration"
    ];

    // What a track's analysis says of it.
    const ANALYSIS_FIELDS = ["analysedVersion", "bpm", "duration", "canMix", "analysisFailed"];

    // The tracks held back, by id, each with where its file is.
    const held = new Map();

    // The files that couldn't be measured, by id and stamp, so that they aren't tried again this
    // visit.
    const unmeasurable = new Set();

    // The keys of the tracks found so far, while folders are being read.
    let knownKeys = null;

    const getKey = (track) => [track.title, track.artist, track.album]
        .map(text => (text || "").normalize("NFC").trim())
        .join("\n");

    const hasSameDuration = (a, b) => !!a.duration && !!b.duration &&
        Math.abs(a.duration - b.duration) <= DURATION_TOLERANCE;

    const groupByKey = (tracks) => {

        const groups = new Map();

        for (const track of tracks) {

            const key = getKey(track);

            if (groups.has(key)) {
                groups.get(key).push(track);
            }
            else {
                groups.set(key, [track]);
            }
        }

        return groups;
    };

    /**
     * Makes a function that finds the track that another is a duplicate of, or null, among those
     * here and those since given to its add function.
     */
    const createFinder = () => {

        const groups = groupByKey(Contents.tracks.values());

        return {
            find: (track) =>
                groups.get(getKey(track))?.find(other => hasSameDuration(other, track)) || null,
            add: (track) => {

                const key = getKey(track);

                if (groups.has(key)) {
                    groups.get(key).push(track);
                }
                else {
                    groups.set(key, [track]);
                }
            }
        };
    };

    /**
     * Holds back a track that's new to the library if it could be a duplicate.  Returns whether it
     * was.
     */
    const hold = (track, source) => {

        knownKeys ??= new Set(Array.from(Contents.tracks.values(), getKey));

        const key = getKey(track);

        if (!knownKeys.has(key)) {

            knownKeys.add(key);

            return false;
        }

        held.set(track.id, { track, source });

        return true;
    };

    /**
     * Gets how long an audio file is, in seconds, as the browser reads it without decoding it, or
     * null if it can't.
     */
    const measure = (file) => new Promise(resolve => {

        const audio = new Audio();
        const url = URL.createObjectURL(file);

        const finish = () => {

            const { duration } = audio;

            clearTimeout(timer);
            audio.onloadedmetadata = audio.onerror = null;
            audio.removeAttribute("src");
            URL.revokeObjectURL(url);
            resolve(isFinite(duration) && duration > 0 ? duration : null);
        };

        const timer = setTimeout(finish, 10000);

        audio.preload = "metadata";
        audio.onloadedmetadata = audio.onerror = finish;
        audio.src = url;
    });

    // Gives a track its duration, if it hasn't one and its file can be read.  Returns whether it
    // did.
    const measureTrack = async (track) => {

        const source = held.get(track.id)?.source || Contents.fileSources.get(track.id);
        const fileKey = track.id + "\n" + track.stamp;

        if (track.duration || !source || unmeasurable.has(fileKey)) return false;

        try {

            const duration = await measure(source instanceof File
                ? source
                : await source.getFile());

            // It may have been analysed meanwhile, which is more exact.
            track.duration ||= duration;
        }
        catch (error) {

            console.warn("Continua couldn't measure " + track.path, error);
        }

        if (!track.duration) unmeasurable.add(fileKey);

        return !!track.duration;
    };

    /**
     * Puts tracks in the order to keep them in: those with files here first, then those already in
     * the library, then those with a test case, corrections made by hand, or an analysis, and then
     * the first added.
     */
    const rank = async (tracks, testCaseIds) => {

        const ranked = [];

        for (const track of tracks) {

            const isHeld = held.has(track.id);
            const analysis = isHeld ? null : await Continua.Store.get("analyses", track.id);

            ranked.push({
                track,
                scores: [
                    isHeld || !Continua.Library.isLost(track.id),
                    !isHeld,
                    testCaseIds.has(track.id),
                    analysis?.corrected && analysis.stamp === track.stamp,
                    !!track.analysedVersion
                ].map(Number)
            });
        }

        const compare = (a, b) => {

            const index = a.scores.findIndex((score, i) => score !== b.scores[i]);

            return index === -1
                ? a.track.addedOn - b.track.addedOn
                : b.scores[index] - a.scores[index];
        };

        return ranked.sort(compare).map(({ track }) => track);
    };

    /**
     * Finds the duplicates among tracks with the same key.  Returns each with the track to keep, as
     * { track, kept }.
     */
    const findDuplicates = async (tracks, testCaseIds) => {

        const isAny = tracks.some((track, i) =>
            tracks.some((other, j) => j > i && hasSameDuration(track, other)));

        if (!isAny) return [];

        const keptTracks = [];
        const duplicates = [];

        for (const track of await rank(tracks, testCaseIds)) {

            const kept = keptTracks.find(other => hasSameDuration(other, track));

            if (kept) {
                duplicates.push({ track, kept });
            }
            else {
                keptTracks.push(track);
            }
        }

        return duplicates;
    };

    // Gives the kept track the duplicate's analysis, if they're the same file and it hasn't its
    // own.
    const passOnAnalysis = async (track, kept) => {

        if (!track.analysedVersion || kept.analysedVersion || track.stamp !== kept.stamp) return;

        const analysis = await Continua.Store.get("analyses", track.id);

        if (!analysis) return;

        await Continua.Store.put("analyses", { ...analysis, trackId: kept.id });
        ANALYSIS_FIELDS.forEach(field => { kept[field] = track[field]; });
        await Continua.Store.put("tracks", kept);
    };

    const remember = (track) => {

        Contents.duplicates.set(
            track.id,
            {
                stamp: track.stamp,
                tags: Object.fromEntries(TAG_FIELDS.map(field => [field, track[field]]))
            });
    };

    const takeOutDuplicates = async () => {

        // One that's in the library already, such as when a folder has been read twice, isn't new.
        for (const id of Array.from(held.keys())) {
            if (Contents.tracks.has(id)) held.delete(id);
        }

        const heldTracks = Array.from(held.values(), ({ track }) => track);
        const groups =
            Array.from(groupByKey(Array.from(Contents.tracks.values()).concat(heldTracks)).values())
                .filter(({ length }) => length > 1);

        const testCaseIds = new Set(groups.length
            ? await Continua.Store.getAllKeys("testCases")
            : []);
        const measured = [];
        const duplicates = [];

        for (const tracks of groups) {

            for (const track of tracks) {
                if (await measureTrack(track)) measured.push(track);
            }

            for (const duplicate of await findDuplicates(tracks, testCaseIds)) {
                duplicates.push(duplicate);
            }
        }

        // A track that's playing stays until the library's next read.
        const { current, incoming } = Continua.Player.getState();
        const keptIds = new Map();
        const removed = [];

        for (const { track, kept } of duplicates) {

            if (track.id === current?.trackId || track.id === incoming?.trackId) continue;

            keptIds.set(track.id, kept.id);
            remember(track);

            if (held.delete(track.id)) continue;

            await passOnAnalysis(track, kept);
            removed.push(track.id);
        }

        // Those that turned out not to be duplicates.
        const added = Array.from(held.values());

        held.clear();

        for (const { track, source } of added) {

            Contents.tracks.set(track.id, track);
            Contents.fileSources.set(track.id, source);
            Contents.duplicates.delete(track.id);
        }

        if (keptIds.size) {

            await Continua.Playlists.replaceTracks(keptIds);
            Continua.PlayerQueue.replaceTracks(keptIds);
        }

        for (const id of removed) {

            Contents.tracks.delete(id);
            Contents.fileSources.delete(id);
        }

        const changed = new Set(measured.concat(added.map(({ track }) => track))
            .filter(track => Contents.tracks.get(track.id) === track));

        if (changed.size) await Continua.Store.putAll("tracks", Array.from(changed));

        if (removed.length) {

            await Continua.Store.removeAll("tracks", removed);

            // Corrections made by hand are kept, in case the file's ever in the library again.
            for (const id of removed) {

                if (!(await Continua.Store.get("analyses", id))?.corrected) {
                    await Continua.Store.remove("analyses", id);
                }
            }
        }

        if (changed.size || removed.length) Continua.Library.notifyChanged();

        await Continua.Store.setSetting(SETTING, Array.from(Contents.duplicates));
    };

    let settling = Promise.resolve();

    /**
     * Adds the tracks held back that aren't duplicates, and takes out of the library any that are.
     * What had those in it has the tracks they're duplicates of instead.
     */
    const settle = () => {

        knownKeys = null;

        // One at a time.
        settling = settling.catch(() => { }).then(takeOutDuplicates);

        return settling;
    };

    const load = async () => {

        Contents.duplicates = new Map(await Continua.Store.getSetting(SETTING, []));
    };

    /**
     * Forgets the duplicates left out of a folder, other than those found in it.
     */
    const forget = (folderId, found) => {

        for (const id of Array.from(Contents.duplicates.keys())) {

            if (id.startsWith(folderId + ":") && !found?.has(id)) Contents.duplicates.delete(id);
        }
    };

    /**
     * Gets a value indicating whether any duplicates left out could take the place of tracks that
     * have been removed.
     */
    const canReplace = (tracks) => {

        const keys = new Set(tracks.map(getKey));

        return Array.from(Contents.duplicates.values()).some(({ tags }) => keys.has(getKey(tags)));
    };

    /**
     * Gets how many of a folder's tracks were left out.
     */
    const getCount = (folderId) => Array.from(Contents.duplicates.keys())
        .filter(id => id.startsWith(folderId + ":")).length;

    // An analysis measures a track exactly, which may show it to be a duplicate.
    Continua.Events.continuaTrackAnalysed.handle((trackId) => {

        const track = Contents.tracks.get(trackId);

        if (!track || Contents.isScanning) return;

        const key = getKey(track);

        if (Continua.Library.getTracks().some(other => other !== track &&
            hasSameDuration(other, track) && getKey(other) === key)) {

            settle().catch(error => console.error(error));
        }
    });

    return {
        createFinder,
        hold,
        measureTrack,
        settle,
        load,
        forget,
        canReplace,
        getCount
    };
})();
