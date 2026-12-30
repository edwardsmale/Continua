/**
 * Runs the tests, several at once, each on a worker of its own, and keeps their results.
 */
Continua.TestRunner = (() => {

    "use strict";

    // Where the results are kept, in the settings.
    const RESULTS_SETTING = "testResults";

    // The last result of each test case that's been run, by track id: { savedOn, result, error,
    // found }, where savedOn is when the test case it was for was saved, and found the fresh
    // analysis (or only its mix points, once the page has been reloaded).
    const results = new Map();

    // How many tests run at once, each on its own thread: one is left for the page, and there's a
    // limit as each holds a whole track's audio.
    const MAX_RUNNING = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1));

    // The tests not yet finished, in order, by track id: { promise, resolve }, and the track ids of
    // those being run.
    const waiting = new Map();
    const running = new Set();

    const resultsChanged = () => Continua.Events.continuaTestResultsChanged.notify();

    // Gets copies of the track's channels for a worker.  The audio isn't kept, as the tests would
    // push the player's tracks out of the decoder's cache.
    const getChannels = async (trackId) => {

        const buffer = await Continua.Decoder.decode(trackId, { keep: false });

        return {
            left: buffer.getChannelData(0).slice(),
            right: buffer.numberOfChannels > 1 ? buffer.getChannelData(1).slice() : null
        };
    };

    /**
     * Runs a test: analyses the test case's track afresh (without storing the analysis) and
     * compares it with what was expected.
     *
     * @returns {Promise<{savedOn: number, result: object|null, error: string|null, found:
     *   object|null}>}
     */
    const runTest = async (testCase) => {

        const { trackId, savedOn } = testCase;
        const failed = (error) => ({ savedOn, result: null, error, found: null });

        if (!Continua.Library.isAvailable(trackId)) {

            return failed(Continua.Library.getTrack(trackId)
                ? "The track's folder isn't connected"
                : "The track isn't in the library: add its folder");
        }

        try {

            const { left, right } = await getChannels(trackId);
            const track = Continua.Library.getTrack(trackId);
            const found = await new Promise((resolve, reject) => {

                // As Continua.Analyser does, but without storing the analysis.
                const worker = new Worker(Continua.AnalysisWorker.WORKER_URL);

                worker.onmessage = (event) => {

                    if (event.data.progress !== undefined) return;

                    worker.terminate();

                    if (event.data.error) {
                        reject(new Error(event.data.error));
                    }
                    else {
                        resolve(event.data.result);
                    }
                };

                worker.onerror = (event) => {

                    worker.terminate();
                    reject(new Error(event.message || "The analysis couldn't be run"));
                };

                worker.postMessage(
                    {
                        id: 1,
                        left,
                        right,
                        tagBpm: track?.tagBpm || null
                    },
                    right ? [left.buffer, right.buffer] : [left.buffer]);
            });

            return {
                savedOn,
                result: Continua.TestComparison.compare(testCase.expected, found),
                error: null,
                found
            };
        }
        catch (error) {

            return failed(error.message);
        }
    };

    /**
     * Keeps the results in the browser, without the whole of the fresh analyses, or the errors,
     * which may only be that a folder isn't connected yet.
     */
    const storeResults = () => Continua.Store.setSetting(
        RESULTS_SETTING,
        {
            version: Continua.Analyser.VERSION,
            results: Array.from(results)
                .filter(([, { result }]) => result)
                .map(([trackId, { savedOn, result, found }]) =>
                    ({
                        trackId,
                        savedOn,
                        result,
                        found: { mixIn: found.mixIn, mixOut: found.mixOut }
                    }))
        });

    /**
     * Loads the results kept in the browser, unless the analysis has changed since.
     */
    const load = async () => {

        const stored = await Continua.Store.getSetting(RESULTS_SETTING, null);

        if (stored?.version !== Continua.Analyser.VERSION) return;

        for (const { trackId, ...entry } of stored.results) {
            results.set(trackId, { ...entry, error: null });
        }
    };

    /**
     * Gets how a test case's test stands.
     *
     * @returns {object|null} { isWaiting } or { isRunning }, its last result (see results), or null
     * if it hasn't been run since the test case was saved.
     */
    const getResult = (testCase) => {

        if (running.has(testCase.trackId)) return { isRunning: true };
        if (waiting.has(testCase.trackId)) return { isWaiting: true };

        const entry = results.get(testCase.trackId);

        return entry?.savedOn === testCase.savedOn ? entry : null;
    };

    // Runs one of the waiting tests, and then whichever is next.
    const runWaiting = async (trackId) => {

        try {

            // As it is now, as it may have been corrected, or removed, while it waited.
            const testCase = await Continua.Store.get("testCases", trackId);

            if (testCase) {

                results.set(trackId, await runTest(testCase));
                await storeResults();
            }
        }
        catch (error) {

            console.error(error);
        }

        const { resolve } = waiting.get(trackId);

        waiting.delete(trackId);
        running.delete(trackId);
        resolve();
        work();
        resultsChanged();
    };

    // Starts as many of the waiting tests as may run at once.
    const work = () => {

        for (const trackId of waiting.keys()) {

            if (running.size >= MAX_RUNNING) return;
            if (running.has(trackId)) continue;

            running.add(trackId);
            runWaiting(trackId);
        }
    };

    /**
     * Runs tests in the background, several at once, their results being kept (see getResult).  One
     * that's already waiting isn't run twice.
     *
     * @param {string[]} [trackIds] - Only these tracks' test cases, ahead of any that are waiting;
     * all of them if left out.
     * @returns {Promise} Resolved once they've all been run.
     */
    const run = async (trackIds) => {

        const wanted = trackIds ||
            (await Continua.TestCases.getAll()).map(testCase => testCase.trackId);
        const others = trackIds ? Array.from(waiting).filter(([trackId]) => !running.has(trackId) &&
            !trackIds.includes(trackId)) : [];

        for (const trackId of wanted) {

            if (waiting.has(trackId)) continue;

            let resolve;
            const promise = new Promise(done => { resolve = done; });

            waiting.set(trackId, { promise, resolve });
        }

        const promises = wanted.map(trackId => waiting.get(trackId).promise);

        // To the back of the queue, behind these.
        for (const [trackId, item] of others) {

            waiting.delete(trackId);
            waiting.set(trackId, item);
        }

        work();
        resultsChanged();

        await Promise.all(promises);
    };

    /**
     * Forgets the result of a test case that's been removed.
     */
    const forget = (trackId) => results.delete(trackId);

    return { load, run, getResult, forget };
})();
