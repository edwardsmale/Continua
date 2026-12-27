/**
 * Runs Continua's analysis (continua-analysis.js) off the page.  It's sent { id, left, right, tagBpm },
 * the channels as Float32Arrays at 44.1 kHz, and posts back { id, progress } as it goes, and then
 * { id, result } or { id, error }.
 */
importScripts("continua-analysis.js");

self.onmessage = (event) => {

    const { id, left, right, tagBpm } = event.data;

    try {

        let lastProgress = 0;

        const result = self.ContinuaAnalysis.analyse(left, right, {
            tagBpm,
            progress: (fraction) => {

                if (fraction - lastProgress >= 0.05 || fraction === 1) {

                    lastProgress = fraction;
                    self.postMessage({ id, progress: fraction });
                }
            }
        });

        self.postMessage({ id, result }, [result.overview.buffer]);
    }
    catch (error) {

        self.postMessage({ id, error: String(error && error.stack || error) });
    }
};
