/**
 * Adding music folders to the library, connecting them again on another visit, and taking them out.
 */
Continua.LibraryFolders = (() => {

    "use strict";

    const Contents = Continua.LibraryContents;

    // Gets a value indicating whether the browser can keep folders between visits.
    const canKeepFolders = () => typeof window.showDirectoryPicker === "function";

    /**
     * Asks for permission to read the folders again, which the browser only allows in
     * answer to a click, and reads those it's given.
     */
    const reconnect = async () => {

        for (const folder of Contents.foldersNeedingPermission.slice()) {

            if (await folder.handle.requestPermission({ mode: "read" }) === "granted") {
                Contents.foldersNeedingPermission = Contents.foldersNeedingPermission.filter(item =>
                    item !== folder);
            }
        }

        Continua.Library.notifyChanged();
        await Continua.LibraryScanning.rescan();
    };

    const hasFile = async (directory, path) => {

        const names = path.split("/");
        const fileName = names.pop();

        try {

            for (const name of names) {
                directory = await directory.getDirectoryHandle(name);
            }

            await directory.getFileHandle(fileName);

            return true;
        }
        catch {

            return false;
        }
    };

    /**
     * Finds the imported folder (see Continua.LibraryImport) that a folder the user has chosen is,
     * by whether it has at least half of a sample of its tracks, whatever its name.
     */
    const findImportedFolder = async (handle) => {

        const SAMPLE_SIZE = 20;

        for (const folder of Contents.folders) {

            if (folder.handle) continue;

            const folderTracks = Continua.Library.getTracks()
                .filter(track => track.folderId === folder.id);
            const step = Math.max(1, folderTracks.length / SAMPLE_SIZE);

            let checked = 0;
            let found = 0;

            for (let i = 0; i < folderTracks.length; i += step) {

                checked++;

                if (await hasFile(handle, folderTracks[Math.floor(i)].path)) found++;
            }

            if (checked && found * 2 >= checked) return folder;
        }

        return null;
    };

    /**
     * Gets a value indicating whether the folder was imported, and has yet to be chosen here.
     */
    const isWaitingToBeChosen = (folder) => !folder.handle && canKeepFolders();

    /**
     * Asks the user for a folder of music, and adds it to the library, or connects it to the
     * imported folder it is.
     */
    const addFolder = async () => {

        if (canKeepFolders()) {

            let handle;

            try {

                handle = await window.showDirectoryPicker({ id: "continua-music", mode: "read" });
            }
            catch (error) {

                // Cancelled.
                if (error.name === "AbortError") return;

                throw error;
            }

            // The same folder added again is read again instead.
            for (const folder of Contents.folders) {

                if (folder.handle && await folder.handle.isSameEntry(handle)) {

                    await Continua.LibraryScanning.rescan();
                    return;
                }
            }

            let folder = await findImportedFolder(handle);

            if (folder) {

                folder.name = handle.name;
                folder.handle = handle;
                await Continua.Store.put("folders", folder);
            }
            else {

                folder = { name: handle.name, handle };
                folder.id = await Continua.Store.put("folders", folder);
                Contents.folders.push(folder);
            }

            Contents.isScanning = true;

            try {

                await Continua.LibraryScanning.scanFolder(folder);
                await Continua.LibraryDuplicates.settle();
            }
            finally {

                Continua.LibraryScanning.finishReading();
            }

            return;
        }

        // Without the File System Access API, the folder is chosen through a file input, and
        // its files can only be read this visit.
        const input = document.createElement("input");

        input.type = "file";
        input.webkitdirectory = true;
        input.multiple = true;

        input.addEventListener("change", async () => {

            const files = Array.from(input.files)
                .filter(file => Continua.LibraryScanning.isAudioFile(file.name));

            if (files.length === 0) return;

            const name = (files[0].webkitRelativePath || files[0].name).split("/")[0];
            let folder = Contents.folders.find(item => !item.handle && item.name === name);

            if (!folder) {

                folder = { name, handle: null };
                folder.id = await Continua.Store.put("folders", folder);
                Contents.folders.push(folder);
            }

            const found = new Set();
            const changed = [];

            for (const file of files) {

                const path = (file.webkitRelativePath || file.name).split("/").slice(1).join("/") ||
                    file.name;

                await Continua.LibraryScanning.addFoundTrack(
                    folder,
                    path,
                    file,
                    file,
                    found,
                    changed);
            }

            await Continua.Store.putAll("tracks", changed);
            await Continua.LibraryScanning.removeMissing(folder, found);
            await Continua.LibraryDuplicates.settle();

            Continua.LibraryScanning.finishReading();
        });

        input.click();
    };

    /**
     * Takes a folder, and its tracks, out of the library.
     */
    const removeFolder = async (folderId) => {

        Contents.folders = Contents.folders.filter(folder => folder.id !== folderId);
        Contents.foldersNeedingPermission = Contents.foldersNeedingPermission.filter(folder =>
            folder.id !== folderId);

        const folderTracks = Continua.Library.getTracks()
            .filter(track => track.folderId === folderId);
        const ids = folderTracks.map(track => track.id);

        await Continua.Playlists.rememberTracks(folderTracks);
        ids.forEach(id => { Contents.tracks.delete(id); Contents.fileSources.delete(id); });

        await Continua.Store.remove("folders", folderId);
        await Continua.Store.removeAll("tracks", ids);
        await Continua.Store.removeAll("analyses", ids);

        Continua.LibraryDuplicates.forget(folderId);
        Continua.Library.notifyChanged();

        // Another folder may have had duplicates of its tracks.
        if (Continua.LibraryDuplicates.canReplace(folderTracks)) {
            await Continua.LibraryScanning.rescan();
        }
        else {
            await Continua.LibraryDuplicates.settle();
        }
    };

    return {
        reconnect,
        isWaitingToBeChosen,
        addFolder,
        removeFolder
    };
})();
