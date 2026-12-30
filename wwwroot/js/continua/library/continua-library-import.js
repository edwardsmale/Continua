/**
 * Adds what's in a file written by Continua.LibraryExport to this library.
 *
 * The browser's access to a music folder can't be in the file, so its tracks wait, unplayable,
 * until the folder is chosen again (see Continua.LibraryFolders.addFolder), when those whose files
 * haven't changed keep their analyses. Duplicates of tracks here aren't imported: what had them has
 * the tracks here instead. Nothing already here is lost: an analysis is only replaced by one that's
 * newer or has been corrected by hand, and a test case by one saved later.
 */
Continua.LibraryImport = (() => {

    "use strict";

    // Analyses are stored a few at a time, as they're large.
    const BATCH_SIZE = 25;

    // What a track's analysis says of it, kept with the track.
    const ANALYSIS_FIELDS = ["analysedVersion", "bpm", "duration", "canMix", "analysisFailed"];

    const fromBase64 = (text) => Uint8Array.from(atob(text), character => character.charCodeAt(0));

    const parseLine = (line) => JSON.parse(
        line,
        (_key, item) =>
            typeof item?.$bytes === "string" ? fromBase64(item.$bytes) : item);

    /**
     * Reads the file's lines. One that isn't gzipped is read too, as some browsers unzip downloads.
     */
    const readLines = async function* (file) {

        const start = new Uint8Array(await file.slice(0, 2).arrayBuffer());
        const isZipped = start[0] === 0x1f && start[1] === 0x8b;
        const bytes = isZipped
            ? file.stream().pipeThrough(new DecompressionStream("gzip"))
            : file.stream();
        const reader = bytes.pipeThrough(new TextDecoderStream()).getReader();

        let parts = [];

        for (;;) {

            const { value, done } = await reader.read();

            if (done) break;

            const pieces = value.split("\n");

            for (let i = 0; i < pieces.length - 1; i++) {

                parts.push(pieces[i]);
                yield parts.join("");
                parts = [];
            }

            parts.push(pieces[pieces.length - 1]);
        }
    };

    /**
     * Reads everything but the analyses, having checked that it's a whole file of a library.
     */
    const readContents = async (file) => {

        const contents = {
            folders: [],
            tracks: [],
            playlists: [],
            testCases: [],
            settings: [],
            analysisCount: 0
        };

        let isStarted = false;
        let isWhole = false;

        try {

            for await (const line of readLines(file)) {

                const entry = parseLine(line);

                if (!isStarted) {

                    if (entry.format !== Continua.LibraryExport.FORMAT) break;

                    if (entry.version > Continua.LibraryExport.FORMAT_VERSION) {
                        throw new RangeError(
                            "That file is from a later version of Continua.  Refresh the page, " +
                            "and try again.");
                    }

                    isStarted = true;
                }
                else if (entry.end) {
                    isWhole = true;
                }
                else if (entry.store === "analyses") {
                    contents.analysisCount++;
                }
                else if (Array.isArray(contents[entry.store])) {
                    contents[entry.store].push(entry.value);
                }
            }
        }
        catch (error) {

            if (error instanceof RangeError) throw error;

            console.warn("Continua couldn't read the file", error);
        }

        if (!isStarted) throw new Error("That isn't a file of a Continua library.");

        if (!isWhole) {
            throw new Error(
                "That file is damaged or incomplete, so nothing was imported.  Export it again.");
        }

        return contents;
    };

    /**
     * Finds the folder here that's the same as an imported one, having at least half its tracks.
     */
    const findSameFolder = (tracks) => Continua.Library.getFolders().find(folder => {

        const isIn = (id) => Continua.Library.getTrack(id) ||
            Continua.LibraryContents.duplicates.has(id);

        return tracks.filter(track => isIn(folder.id + ":" + track.path)).length * 2 >=
            tracks.length;
    });

    /**
     * Imports the file.  The page should be loaded again afterwards, to show what's been imported.
     *
     * @returns {object} The numbers of tracks, playlists and test cases imported, and of duplicate
     *   tracks left out.
     */
    const importFile = async (file, onProgress) => {

        const contents = await readContents(file);
        const outcome = { tracks: 0, duplicates: 0, playlists: 0, testCases: 0 };

        // ---- Folders and tracks ----

        const tracksByFolder = new Map();

        for (const track of contents.tracks) {

            if (!tracksByFolder.has(track.folderId)) tracksByFolder.set(track.folderId, []);

            tracksByFolder.get(track.folderId).push(track);
        }

        // The tracks here, by their ids in the file, and those of them that are new.
        const imported = new Map();
        const newTracks = [];
        const finder = Continua.LibraryDuplicates.createFinder();

        for (const { id, name } of contents.folders) {

            const tracks = tracksByFolder.get(id);

            if (!tracks) continue;

            const same = findSameFolder(tracks);
            let folderId = same?.id;

            for (const track of tracks) {

                const existing = same && Continua.Library.getTrack(same.id + ":" + track.path);
                const original = existing ? null : finder.find(track);

                if (original) {

                    imported.set(track.id, { track, here: original, isNew: false });
                    outcome.duplicates++;
                    continue;
                }

                // One not found in a folder that's connected here is no longer in it.
                if (!existing && same?.handle) continue;

                // Only once there's a track for it.
                folderId ??= await Continua.Store.put("folders", { name, handle: null });

                const here = existing || { ...track, id: folderId + ":" + track.path, folderId };

                if (!existing) {

                    newTracks.push(here);
                    finder.add(here);
                }

                imported.set(track.id, { track, here, isNew: !existing });
            }
        }

        await Continua.Store.putAll("tracks", newTracks);
        outcome.tracks = newTracks.length;

        const toHere = (trackId) => imported.get(trackId)?.here.id;

        // ---- Playlists, test cases and settings ----

        const playlists = Continua.Playlists.getAll().slice();

        for (const { name, trackIds, createdOn } of contents.playlists) {

            const playlist = { name, trackIds: trackIds.map(toHere).filter(Boolean), createdOn };

            // The same file may be imported again.
            const isHere = playlists.some(item => item.name === name &&
                item.trackIds.join("\n") === playlist.trackIds.join("\n"));

            if (isHere) continue;

            await Continua.Store.put("playlists", playlist);
            playlists.push(playlist);
            outcome.playlists++;
        }

        for (const testCase of contents.testCases) {

            const trackId = toHere(testCase.trackId);

            if (!trackId) continue;

            const existing = await Continua.Store.get("testCases", trackId);

            if (existing && existing.savedOn >= testCase.savedOn) continue;

            // Its corrections come with the track's analysis.
            await Continua.Store.put("testCases", { ...testCase, trackId, restoredTo: trackId });
            outcome.testCases++;
        }

        for (const { key, value } of contents.settings) {

            if (!Continua.LibraryExport.SETTINGS.includes(key)) continue;

            // A choice already made here is kept.
            const current = await Continua.Store.getSetting(key, null);

            if (current !== null && !(key === "queue" && !current.length)) continue;

            await Continua.Store.setSetting(
                key,
                key === "queue" ? value.map(toHere).filter(Boolean) : value);
        }

        // ---- Analyses ----

        let analyses = [];
        let updatedTracks = [];
        let count = 0;

        const storeBatch = async () => {

            await Continua.Store.putAll("analyses", analyses);
            await Continua.Store.putAll("tracks", updatedTracks);
            analyses = [];
            updatedTracks = [];
            onProgress?.(count / contents.analysisCount);
        };

        for await (const line of readLines(file)) {

            const { store, value } = parseLine(line);

            if (store !== "analyses") continue;

            count++;

            const match = imported.get(value.trackId);

            if (!match) continue;

            const { track, here, isNew } = match;

            if (!isNew) {

                if (here.stamp !== value.stamp) continue;

                const current = await Continua.Store.get("analyses", here.id);
                const isCurrentKept = current && current.stamp === here.stamp &&
                    (current.corrected || !value.corrected && current.version >= value.version);

                if (isCurrentKept) continue;

                const updated = { ...here };

                ANALYSIS_FIELDS.forEach(field => { updated[field] = track[field]; });
                updatedTracks.push(updated);
            }

            analyses.push({ ...value, trackId: here.id });

            if (analyses.length >= BATCH_SIZE) await storeBatch();
        }

        await storeBatch();

        return outcome;
    };

    return { importFile };
})();
