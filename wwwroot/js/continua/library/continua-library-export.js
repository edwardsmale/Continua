/**
 * Writes everything Continua keeps in the browser, apart from the music itself and the browser's
 * access to its folders, to a file, for Continua.LibraryImport to read on another site, browser or
 * computer.
 *
 * The file is gzipped text, a JSON value to a line: a header, then { store, value } for each thing
 * stored, with the analyses last as they're nearly all of it, and then { end: true }, without which
 * a file isn't whole.  A Uint8Array is written as { $bytes: base64 }.
 */
Continua.LibraryExport = (() => {

    "use strict";

    const FORMAT = "ContinuaLibrary";
    const FORMAT_VERSION = 1;

    // The settings that are the listener's choices.
    const SETTINGS = [
        "volume", "autoMix", "returnToOwnTempo", "darkMode", "backgroundAnalysis", "queue",
        "waveformHeight", "waveformStyle"
    ];

    // The waveform's height is in localStorage (see Continua.NowPlayingResizing).
    const WAVEFORM_HEIGHT_KEY = "continua-waveform-height";

    const toBase64 = (bytes) => {

        let binary = "";

        for (let i = 0; i < bytes.length; i += 8192) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        }

        return btoa(binary);
    };

    const toLine = (value) => JSON.stringify(
        value,
        (_key, item) =>
            item instanceof Uint8Array ? { $bytes: toBase64(item) } : item) + "\n";

    const createLines = async function* (onProgress) {

        yield toLine({ format: FORMAT, version: FORMAT_VERSION, exportedOn: Date.now() });

        // A folder's handle can't be written: its name is enough to ask for it again.
        for (const { id, name } of await Continua.Store.getAll("folders")) {
            yield toLine({ store: "folders", value: { id, name } });
        }

        for (const store of ["tracks", "playlists", "testCases"]) {

            for (const value of await Continua.Store.getAll(store)) {
                yield toLine({ store, value });
            }
        }

        for (const key of SETTINGS) {

            const value = key === "waveformHeight" &&
                Number(localStorage.getItem(WAVEFORM_HEIGHT_KEY)) ||
                await Continua.Store.getSetting(key, null);

            if (value !== null) yield toLine({ store: "settings", value: { key, value } });
        }

        // One at a time, as they're large.
        const trackIds = await Continua.Store.getAllKeys("analyses");

        for (let i = 0; i < trackIds.length; i++) {

            const value = await Continua.Store.get("analyses", trackIds[i]);

            if (value) yield toLine({ store: "analyses", value });

            onProgress?.((i + 1) / trackIds.length);
        }

        yield toLine({ end: true });
    };

    /**
     * Gets the file, as a Blob.
     */
    const createFile = (onProgress) => {

        const lines = createLines(onProgress);

        const stream = new ReadableStream({
            pull: async (controller) => {

                const { value, done } = await lines.next();

                if (done) {
                    controller.close();
                }
                else {
                    controller.enqueue(value);
                }
            }
        });

        return new Response(stream.pipeThrough(new TextEncoderStream())
            .pipeThrough(new CompressionStream("gzip"))).blob();
    };

    /**
     * Has the browser download the file.
     */
    const download = async (onProgress) => {

        const link = document.createElement("a");

        link.href = URL.createObjectURL(await createFile(onProgress));
        link.download = "continua-library-" + new Date().toISOString().substring(0, 10) +
            ".json.gz";

        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    };

    return { FORMAT, FORMAT_VERSION, SETTINGS, createFile, download };
})();
