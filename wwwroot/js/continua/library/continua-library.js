/**
 * The music library: the folders on this computer, and the tracks found in them.  It reads them
 * with the File System Access API (or, where the browser hasn't got it, from folders chosen each
 * visit).
 *
 * The audio files never leave this computer: they're read by the browser, from the folders the user
 * chooses, and analysed on a worker.
 */
Continua.Library = (() => {

    "use strict";

    const Contents = Continua.LibraryContents;

    const getTrack = (trackId) => Contents.tracks.get(trackId) || null;

    const getTracks = () => Array.from(Contents.tracks.values());

    const getFolders = () => Contents.folders;

    const getFoldersNeedingPermission = () => Contents.foldersNeedingPermission;

    /**
     * Gets a value indicating whether the track's file can be read this visit.
     */
    const isAvailable = (trackId) => Contents.fileSources.has(trackId);

    const getFile = async (trackId) => {

        const source = Contents.fileSources.get(trackId);

        if (!source) {
            throw new Error(
                "This track's folder isn't connected.  Add the folder again to play it.");
        }

        return source instanceof File ? source : source.getFile();
    };

    // Notified at most every 300 ms, as a scan adds tracks quickly.
    const notifyChanged = (() => {

            let timer = null;

            return () => {

                clearTimeout(timer);
                timer = setTimeout(() => Continua.Events.continuaLibraryChanged.notify(), 300);
            };
        })();

    /**
     * Gets a value indicating whether a track is gone from the library, or is in an imported folder
     * that hasn't been chosen here.
     */
    const isLost = (trackId) => {

        if (isAvailable(trackId)) return false;

        const track = Contents.tracks.get(trackId);

        return !track || !Contents.folders.find(folder => folder.id === track.folderId)?.handle;
    };

    /**
     * Updates a track's stored details, such as its BPM once it's been analysed.
     */
    const updateTrack = async (trackId, changes) => {

        const track = Contents.tracks.get(trackId);

        if (!track) return;

        Object.assign(track, changes);
        await Continua.Store.put("tracks", track);
        notifyChanged();
    };

    /**
     * Loads the library as it was stored, and then reads the folders it can for changes.
     */
    const load = async () => {

        Contents.folders = await Continua.Store.getAll("folders");

        for (const track of await Continua.Store.getAll("tracks")) {
            Contents.tracks.set(track.id, track);
        }

        await Continua.LibraryDuplicates.load();
        await Continua.LibraryDuplicates.settle();

        Contents.foldersNeedingPermission = [];

        for (const folder of Contents.folders) {

            if (folder.handle &&
                await folder.handle.queryPermission({ mode: "read" }) !== "granted") {

                Contents.foldersNeedingPermission.push(folder);
            }
        }

        Continua.Events.continuaLibraryChanged.notify();

        await Continua.LibraryScanning.rescan();
    };

    return {
        getTrack,
        getTracks,
        getFolders,
        getFoldersNeedingPermission,
        isAvailable,
        getFile,
        notifyChanged,
        isLost,
        updateTrack,
        load
    };
})();
