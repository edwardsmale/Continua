/**
 * FFTDataBuilder: the totals and scores of a track's slices, from their magnitudes.
 */
Continua.AnalysisFftData = (() => {

    "use strict";

    const { LF_FREQ, NUM_FREQS, VLF_FREQ } = Continua.AnalysisConstants;

    /**
     * FFTDataBuilder: the slices' totals and scores.
     */
    const buildFftData = (magnitudes) => {

        const numSlices = Math.floor(magnitudes.length / NUM_FREQS);

        const fft = {
            trackLength: numSlices,
            magnitudes,
            sliceMags: new Float32Array(numSlices),
            sliceLFs: new Float32Array(numSlices),
            sliceVLFs: new Float32Array(numSlices),
            magScores: new Float32Array(numSlices),
            lfScores: new Float32Array(numSlices),
            vlfScores: new Float32Array(numSlices)
        };

        let magIndex = 0;

        for (let i = 0; i < numSlices; i++) {

            let vlfTotal = 0;

            for (let f = 1; f < VLF_FREQ; f++) {
                vlfTotal += magnitudes[magIndex + f];
            }

            let lfTotal = vlfTotal;

            for (let f = VLF_FREQ; f < LF_FREQ; f++) {
                lfTotal += magnitudes[magIndex + f];
            }

            let total = lfTotal;

            for (let f = LF_FREQ; f < NUM_FREQS; f++) {
                total += magnitudes[magIndex + f];
            }

            fft.sliceMags[i] = total;
            fft.sliceLFs[i] = lfTotal / 33554432;
            fft.sliceVLFs[i] = vlfTotal / 1248576;

            magIndex += NUM_FREQS;
        }

        if (numSlices < 4) return fft;

        // The rise from the two slices before to the slice and the one after.
        const scoreRises = (values, scores, factor, postFactor) => {

            let max = 0;

            scores[1] = Math.max(values[1], values[2]) * postFactor - values[0];

            for (let i = 2; i < numSlices - 1; i++) {

                const pre = Math.max(values[i - 2], values[i - 1]);
                const post = Math.max(values[i], values[i + 1]);

                scores[i] = factor * (post * postFactor - pre);
                max = Math.max(max, post - pre);
            }

            scores[0] = Math.max(scores[1], scores[2]);
            scores[numSlices - 1] = values[numSlices - 1] * postFactor -
                Math.max(values[numSlices - 3], values[numSlices - 2]);

            return max;
        };

        const magScoresMax = scoreRises(fft.sliceMags, fft.magScores, 1, 1);
        const lfScoresMax = scoreRises(fft.sliceLFs, fft.lfScores, 1, 1);

        let sliceMagsTotal = 0;

        for (let i = 0; i < numSlices; i++) {
            sliceMagsTotal += fft.sliceMags[i];
        }

        const vlfFactor = sliceMagsTotal > 0 ? 46000000 / (sliceMagsTotal / numSlices) : 0;

        scoreRises(fft.sliceVLFs, fft.vlfScores, vlfFactor, 1.1);

        const lfFactor = lfScoresMax > 0 ? 0.5 / lfScoresMax : 0;
        const magScoresFactor = magScoresMax > 0 ? 0.5 / magScoresMax : 0;

        for (let i = 0; i < numSlices; i++) {

            fft.lfScores[i] *= lfFactor;
            fft.magScores[i] *= magScoresFactor;
        }

        return fft;
    };

    return { buildFftData };
})();
