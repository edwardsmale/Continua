/**
 * The FFT (Bo's Fft.cpp): a 512-point FFT of each channel of each slice, unwindowed, the magnitudes of bins 1 to 63 of
 * the two channels added.
 */
Continua.AnalysisFft = (() => {

    "use strict";

    const { NUM_FREQS, SLICE_LENGTH } = Continua.AnalysisConstants;

    const createFft = (size) => {

        const levels = Math.log2(size);
        const reverse = new Uint32Array(size);

        for (let i = 0; i < size; i++) {

            let r = 0;

            for (let b = 0; b < levels; b++) {
                r |= ((i >> b) & 1) << (levels - 1 - b);
            }

            reverse[i] = r;
        }

        const cos = new Float64Array(size / 2);
        const sin = new Float64Array(size / 2);

        for (let i = 0; i < size / 2; i++) {

            cos[i] = Math.cos(2 * Math.PI * i / size);
            sin[i] = Math.sin(2 * Math.PI * i / size);
        }

        const re = new Float64Array(size);
        const im = new Float64Array(size);

        // Adds the magnitudes of the first `count` bins of the input to the output.
        const addMagnitudes = (input, offset, output, outputOffset, count) => {

            for (let i = 0; i < size; i++) {

                re[reverse[i]] = input[offset + i] || 0;
                im[reverse[i]] = 0;
            }

            for (let length = 2; length <= size; length <<= 1) {

                const half = length >> 1;
                const step = size / length;

                for (let start = 0; start < size; start += length) {

                    for (let k = 0; k < half; k++) {

                        const c = cos[k * step];
                        const s = -sin[k * step];
                        const a = start + k;
                        const b = a + half;
                        const tr = re[b] * c - im[b] * s;
                        const ti = re[b] * s + im[b] * c;

                        re[b] = re[a] - tr;
                        im[b] = im[a] - ti;
                        re[a] += tr;
                        im[a] += ti;
                    }
                }
            }

            for (let i = 1; i < count; i++) {
                output[outputOffset + i] += Math.sqrt(re[i] * re[i] + im[i] * im[i]);
            }

            // The rest, above the frequencies BeatMap uses, summed (not in BeatMap).
            let rest = 0;

            for (let i = count; i < size / 2; i++) {
                rest += Math.sqrt(re[i] * re[i] + im[i] * im[i]);
            }

            return rest;
        };

        return { addMagnitudes };
    };

    /**
     * Gets each slice's magnitudes (slice-major, NUM_FREQS to a slice, the first always 0),
     * scaled as Bo does, so that the largest is 6,000,000.
     * Each slice's magnitudes above those go in highs, summed (and unscaled).
     */
    const getMagnitudes = (left, right, progress, highs) => {

        const numSlices = Math.floor(left.length / SLICE_LENGTH);
        const magnitudes = new Float32Array(numSlices * NUM_FREQS);
        const fft = createFft(SLICE_LENGTH);

        // The samples as 16-bit values, as Bo reads them.
        const scaled = new Float64Array(SLICE_LENGTH);

        for (let s = 0; s < numSlices; s++) {

            for (const channel of right ? [left, right] : [left, left]) {

                for (let i = 0; i < SLICE_LENGTH; i++) {
                    scaled[i] = channel[s * SLICE_LENGTH + i] * 32767;
                }

                highs[s] += fft.addMagnitudes(scaled, 0, magnitudes, s * NUM_FREQS, NUM_FREQS);
            }

            if (progress && s % 5000 === 0) progress(0.3 * s / numSlices);
        }

        let max = 0;

        for (let i = 0; i < magnitudes.length; i++) {
            if (magnitudes[i] > max) max = magnitudes[i];
        }

        const adjust = max > 0 ? 6000000 / max : 1;

        for (let i = 0; i < magnitudes.length; i++) {
            magnitudes[i] *= adjust;
        }

        return magnitudes;
    };

    return { getMagnitudes };
})();
