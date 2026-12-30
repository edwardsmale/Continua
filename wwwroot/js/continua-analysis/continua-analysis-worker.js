/**
 * Runs Continua's analysis off the page.  The worker is sent { id, left, right, tagBpm }, the
 * channels as Float32Arrays at 44.1 kHz, and posts back { id, progress } as it goes, and then { id,
 * result } or { id, error }.
 */
Continua.AnalysisWorker = (() => {

    "use strict";

    const analyse = ({ id, left, right, tagBpm }) => {

        try {

            let lastProgress = 0;

            const result = Continua.Analysis.analyse(
                left,
                right,
                {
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

    self.onmessage = (event) => analyse(event.data);

    return { analyse };
})();
