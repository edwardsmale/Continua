/**
 * The worker that the tracks are analysed on, one at a time.  Its script is a bundle of its own, of
 * js/continua-analysis/.
 */
Continua.AnalysisWorker = (() => {

    "use strict";

    // The bundle's address, found from this one's, as Continua may be served from a folder of a
    // site.
    const WORKER_URL = new URL("continua-analysis.js", document.currentScript.src).href;

    let worker = null;
    let nextId = 1;
    const pending = new Map();

    const getWorker = () => {

        if (!worker) {

            worker = new Worker(WORKER_URL);

            worker.onmessage = (event) => {

                const { id, progress, result, error } = event.data;
                const job = pending.get(id);

                if (!job) return;

                if (progress !== undefined) {

                    job.onProgress?.(progress);
                    return;
                }

                pending.delete(id);

                if (error) {
                    job.reject(new Error(error));
                }
                else {
                    job.resolve(result);
                }
            };
        }

        return worker;
    };

    const runOnWorker = (buffer, tagBpm, onProgress) => new Promise((resolve, reject) => {

        const id = nextId++;

        // Copies, as the decoded buffer may be playing.
        const left = buffer.getChannelData(0).slice();
        const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1).slice() : null;

        pending.set(id, { resolve, reject, onProgress });

        getWorker().postMessage(
            {
                id,
                left,
                right,
                tagBpm
            },
            right ? [left.buffer, right.buffer] : [left.buffer]);
    });

    return { WORKER_URL, runOnWorker };
})();
