/**
 * Reads the music folders, for tracks added, changed or removed.
 */
Continua.LibraryScanning = (() => {

    "use strict";

    const Contents = Continua.LibraryContents;

    const AUDIO_EXTENSIONS = [
        "mp3", "m4a", "mp4", "aac", "flac", "wav", "ogg", "oga", "opus", "webm", "m4b", "aif",
        "aiff"
    ];

    const isAudioFile = (name) => AUDIO_EXTENSIONS.includes(name.split(".").pop().toLowerCase());

    const getStamp = (file) => file.size + ":" + file.lastModified;

    /**
     * Adds a track found in a folder, reading its tags if it's new or its file has changed.  One
     * that could be a duplicate is held back until the folders have been read (see
     * Continua.LibraryDuplicates).
     */
    const addFoundTrack = async (folder, path, file, source, found, changed) => {

        const id = folder.id + ":" + path;
        const stamp = getStamp(file);

        found.add(id);
        Contents.fileSources.set(id, source);

        const existing = Contents.tracks.get(id);

        if (existing && existing.stamp === stamp) return;

        const duplicate = existing ? null : Contents.duplicates.get(id);
        const tags = duplicate?.stamp === stamp
            ? duplicate.tags
            : await Continua.Tags.read(file, path);

        const track = {
            ...existing,
            ...tags,
            id,
            folderId: folder.id,
            path,
            stamp,
            addedOn: existing?.addedOn || Date.now(),

            // The analysis is redone for a changed file.
            analysedVersion: existing && existing.stamp === stamp ? existing.analysedVersion : null,
            bpm: existing && existing.stamp === stamp ? existing.bpm : null,
            duration: tags.duration ||
                (existing && existing.stamp === stamp ? existing.duration : null)
        };

        if (!existing && Continua.LibraryDuplicates.hold(track, source)) {

            Contents.fileSources.delete(id);
            return;
        }

        Contents.tracks.set(id, track);
        Contents.duplicates.delete(id);
        changed.push(track);

        if (changed.length >= 50) {

            await Continua.Store.putAll("tracks", changed.splice(0));
            Continua.Library.notifyChanged();
        }
    };

    const scanDirectory = async (folder, directory, prefix, found, changed) => {

        for await (const entry of directory.values()) {

            const path = prefix + entry.name;

            if (entry.kind === "directory") {
                await scanDirectory(folder, entry, path + "/", found, changed);
            }
            else if (isAudioFile(entry.name)) {

                try {

                    await addFoundTrack(folder, path, await entry.getFile(), entry, found, changed);
                }
                catch (error) {

                    console.warn("Continua couldn't read " + path, error);
                }
            }
        }
    };

    /**
     * Takes out of the library those of the folder's tracks that weren't found in it.
     */
    const removeMissing = async (folder, found) => {

        const missingTracks = Continua.Library.getTracks()
            .filter(track => track.folderId === folder.id && !found.has(track.id));
        const missing = missingTracks.map(track => track.id);

        Continua.LibraryDuplicates.forget(folder.id, found);
        await Continua.Playlists.rememberTracks(missingTracks);
        missing.forEach(id => { Contents.tracks.delete(id); Contents.fileSources.delete(id); });

        if (missing.length) {

            await Continua.Store.removeAll("tracks", missing);
            await Continua.Store.removeAll("analyses", missing);
        }
    };

    const scanFolder = async (folder) => {

        const found = new Set();
        const changed = [];

        Continua.Events.continuaAnalysisProgress.notify({ text: "Reading " + folder.name + "…" });

        await scanDirectory(folder, folder.handle, "", found, changed);
        await Continua.Store.putAll("tracks", changed);
        await removeMissing(folder, found);
    };

    /**
     * Reads every connected folder again, for tracks added, changed or removed.
     */
    const rescan = async () => {

        if (Contents.isScanning) return;

        Contents.isScanning = true;

        try {

            for (const folder of Contents.folders) {

                if (!folder.handle) continue;

                const permission = await folder.handle.queryPermission({ mode: "read" });

                if (permission === "granted") await scanFolder(folder);
            }

            await Continua.LibraryDuplicates.settle();
        }
        finally {

            finishReading();
        }
    };

    // Once folders have been read: the test cases and playlists then find their tracks again, and
    // any new tracks are analysed.
    const finishReading = () => {

        Contents.isScanning = false;
        Continua.Library.notifyChanged();
        Continua.Events.continuaFoldersRead.notify();
    };

    return {
        isAudioFile,
        addFoundTrack,
        removeMissing,
        scanFolder,
        rescan,
        finishReading
    };
})();
