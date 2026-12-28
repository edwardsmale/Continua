/**
 * The browser's IndexedDB database, which Continua keeps everything in, so that nothing is worked out twice: the music
 * folders (their handles), the tracks' tags, their analyses (beats, downbeats, phrases, mix points and waveform), the
 * playlists, the test cases and the settings.
 */
Continua.Store = (() => {

    "use strict";

    const DATABASE_NAME = "Continua";
    const DATABASE_VERSION = 1;

    let opening = null;

    const open = () => {

        opening ??= new Promise((resolve, reject) => {

            const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

            request.onupgradeneeded = () => {

                const db = request.result;

                db.createObjectStore("folders", { keyPath: "id", autoIncrement: true });
                db.createObjectStore("tracks", { keyPath: "id" });
                db.createObjectStore("analyses", { keyPath: "trackId" });
                db.createObjectStore("playlists", { keyPath: "id", autoIncrement: true });
                db.createObjectStore("testCases", { keyPath: "trackId" });
                db.createObjectStore("settings", { keyPath: "key" });
            };

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });

        return opening;
    };

    const run = async (storeName, mode, action) => {

        const db = await open();

        return new Promise((resolve, reject) => {

            const transaction = db.transaction(storeName, mode);
            const request = action(transaction.objectStore(storeName));

            transaction.oncomplete = () => resolve(request?.result);
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
    };

    const get = (storeName, key) => run(storeName, "readonly", store => store.get(key));
    const getAll = (storeName) => run(storeName, "readonly", store => store.getAll());
    const getAllKeys = (storeName) => run(storeName, "readonly", store => store.getAllKeys());
    const put = (storeName, value) => run(storeName, "readwrite", store => store.put(value));
    const remove = (storeName, key) => run(storeName, "readwrite", store => store.delete(key));

    // Puts many values in one transaction.
    const putAll = (storeName, values) => run(storeName, "readwrite", store => {

        values.forEach(value => store.put(value));

        return null;
    });

    // Deletes many keys in one transaction.
    const removeAll = (storeName, keys) => run(storeName, "readwrite", store => {

        keys.forEach(key => store.delete(key));

        return null;
    });

    const getSetting = async (key, defaultValue) => {

        const entry = await get("settings", key);

        return entry === undefined ? defaultValue : entry.value;
    };

    const setSetting = (key, value) => put("settings", { key, value });

    return { get, getAll, getAllKeys, put, putAll, remove, removeAll, getSetting, setSetting };
})();
