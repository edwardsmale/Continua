/**
 * The overview of a track's waveform, to draw (not in BeatMap).
 */
Continua.AnalysisOverview = (() => {

    "use strict";

    const { LF_FREQ, NUM_FREQS, OVERVIEW_RATE, SAMPLE_RATE, SLICE_LENGTH, VLF_FREQ } =
        Continua.AnalysisConstants;

    /**
     * Gets the waveform overview: OVERVIEW_RATE columns a second, each with its peak amplitude and
     * the share of its magnitude that's low, mid and high frequency (for colouring), 0 to 255.
     */
    const buildOverview = (left, right, magnitudes) => {

        const columnLength = SAMPLE_RATE / OVERVIEW_RATE;
        const columnCount = Math.ceil(left.length / columnLength);
        const overview = new Uint8Array(columnCount * 4);
        const peaks = new Float32Array(columnCount);
        const numSlices = Math.floor(magnitudes.length / NUM_FREQS);

        let maxPeak = 0;

        for (let c = 0; c < columnCount; c++) {

            const start = Math.floor(c * columnLength);
            const stop = Math.min(left.length, Math.floor((c + 1) * columnLength));
            let peak = 0;

            for (let i = start; i < stop; i++) {

                const value = Math.abs(right ? (left[i] + right[i]) / 2 : left[i]);

                if (value > peak) peak = value;
            }

            peaks[c] = peak;
            maxPeak = Math.max(maxPeak, peak);
        }

        for (let c = 0; c < columnCount; c++) {

            const s = Math.min(numSlices - 1, Math.floor(c * columnLength / SLICE_LENGTH));
            let low = 0;
            let mid = 0;
            let high = 0;

            if (s >= 0) {

                for (let f = 1; f < NUM_FREQS; f++) {

                    const value = magnitudes[s * NUM_FREQS + f];

                    if (f < VLF_FREQ) {
                        low += value;
                    }
                    else if (f < LF_FREQ) {
                        mid += value;
                    }
                    else {
                        high += value * 2;
                    }
                }
            }

            const total = low + mid + high || 1;

            overview[c * 4] = Math.round(255 * Math.sqrt(peaks[c] / (maxPeak || 1)));
            overview[c * 4 + 1] = Math.round(255 * low / total);
            overview[c * 4 + 2] = Math.round(255 * mid / total);
            overview[c * 4 + 3] = Math.round(255 * high / total);
        }

        return overview;
    };

    return { buildOverview };
})();
