/**
 * Continua.EarlierData: what Continua kept in the browser when it was called Temper, on this same site.
 * The first time Continua opens its database, the earlier one's contents are copied into it, so that
 * nothing has to be analysed, corrected or put into playlists again.  The earlier database is left as it was.
 *
 * A browser keeps each site's data apart, so there's nothing for this to find on continuamusic.com:
 * it can go once Continua is served only from there, apart from TEST_CASES_FORMAT, for files exported
 * under the earlier name.
 */
(() => {

    "use strict";

    const Continua = window.Continua = window.Continua || {};

    const DATABASE_NAME = "Temper";
    const WAVEFORM_HEIGHT_KEY = "temper-waveform-height";

    // The setting saying that the copying has been finished.
    const COPIED_SETTING = "earlierDataCopied";

    // Values are copied a few at a time, as the tracks' analyses are large.
    const BATCH_SIZE = 25;

    const toPromise = (request) => new Promise((resolve, reject) => {

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });

    const putAll = (db, storeName, values) => new Promise((resolve, reject) => {

        const transaction = db.transaction(storeName, "readwrite");
        const store = transaction.objectStore(storeName);

        values.forEach(value => store.put(value));

        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });

    /**
     * Copies the earlier database, if there is one, into Continua's, unless that's been done.  If it
     * fails part of the way, it's done again the next time.
     */
    const copyTo = async (db) => {

        const copied = await toPromise(db.transaction("settings").objectStore("settings").get(COPIED_SETTING));

        if (copied) return;

        const exists = (await indexedDB.databases()).some(database => database.name === DATABASE_NAME);

        if (exists) {

            const earlier = await toPromise(indexedDB.open(DATABASE_NAME));

            try {

                for (const storeName of earlier.objectStoreNames) {

                    if (!db.objectStoreNames.contains(storeName)) continue;

                    const keys = await toPromise(earlier.transaction(storeName).objectStore(storeName).getAllKeys());

                    for (let i = 0; i < keys.length; i += BATCH_SIZE) {

                        const store = earlier.transaction(storeName).objectStore(storeName);
                        const values = await Promise.all(keys.slice(i, i + BATCH_SIZE).map(key => toPromise(store.get(key))));

                        await putAll(db, storeName, values);
                    }
                }
            }
            finally {

                earlier.close();
            }
        }

        await putAll(db, "settings", [{ key: COPIED_SETTING, value: true }]);
    };

    // The waveform's height is read as the page is first drawn, so it's copied straight away.
    const waveformHeight = localStorage.getItem(WAVEFORM_HEIGHT_KEY);

    if (waveformHeight && !localStorage.getItem("continua-waveform-height")) {

        localStorage.setItem("continua-waveform-height", waveformHeight);
    }

    Continua.EarlierData = { copyTo, TEST_CASES_FORMAT: "TemperTestCases" };
})();
