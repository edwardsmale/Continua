/**
 * What's in the library, which Continua.Library and the files beside it share.
 */
Continua.LibraryContents = (() => {

    "use strict";

    return {

        // The tracks, by id (folderId:path), as stored.
        tracks: new Map(),

        // Where each track's file is this visit: its FileSystemFileHandle, or a File chosen through
        // the folder input.
        fileSources: new Map(),

        // The files left out for being duplicates of tracks (see Continua.LibraryDuplicates), by
        // the ids they'd have, each with its stamp and tags, so that they aren't read each time.
        duplicates: new Map(),

        folders: [],

        // The folders whose handles need the user's permission again before they can be read.
        foldersNeedingPermission: [],

        isScanning: false
    };
})();
