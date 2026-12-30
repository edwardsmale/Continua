/**
 * PhraseScoreCalculator: how much a position is the start of a phrase, by how much the spectrum
 * before it differs from the one after it, and how much melody there is.
 */
Continua.AnalysisPhraseScores = (() => {

    "use strict";

    const { toInt } = Continua.AnalysisNumbers;
    const { NUM_FREQS } = Continua.AnalysisConstants;

    /**
     * PhraseScoreCalculator.GetPhraseScore: how much the position is the start of a phrase, as
     * how much more the numBeats before it differ from it than the numBeats after it do.
     */
    const getPhraseScore = (a, pos, beatLength, numBeats) => {

        const start = toInt(pos - beatLength * numBeats);
        const middle = toInt(pos);
        const numSlices = middle - start;
        const stop = middle + numSlices;
        const magnitudes = a.fft.magnitudes;

        if (middle + numSlices >= a.fft.trackLength) return 0;

        const qa = start * NUM_FREQS;
        const qb = middle * NUM_FREQS;
        const qc = stop * NUM_FREQS;

        let sum = 0;
        let num = 0;

        for (let i = 0; i < numSlices * NUM_FREQS; i++) {

            if (qa + i >= 0 && qc + i < magnitudes.length) {

                const mab = magnitudes[qa + i] - magnitudes[qb + i];
                const mcb = magnitudes[qc + i] - magnitudes[qb + i];

                sum += 0.0000000001 * (mab * mab - mcb * mcb);
                num++;
            }
        }

        return num ? sum / num : 0;
    };

    /**
     * DownBeatPhraseScoreCalculator.GetDownPhraseScore: as the phrase score, unscaled.
     */
    const getDownPhraseScore = (a, pos, beatLength, numBeats) => {

        const start = toInt(pos - beatLength * numBeats);
        const middle = toInt(pos);
        const numSlices = middle - start;
        const stop = middle + numSlices;
        const magnitudes = a.fft.magnitudes;

        if (start < 0 || stop + numSlices >= a.fft.trackLength) return 0;

        const qa = start * NUM_FREQS;
        const qb = middle * NUM_FREQS;
        const qc = stop * NUM_FREQS;
        const num = numSlices * NUM_FREQS;

        let sum = 0;

        for (let i = 1; i < num; i++) {

            const mab = magnitudes[qa + i] - magnitudes[qb + i];
            const mcb = magnitudes[qc + i] - magnitudes[qb + i];

            sum += mab * mab - mcb * mcb;
        }

        return sum / numBeats;
    };

    /**
     * HasMelodyScoreCalculator.GetScore: how much the spectrum between the positions is peaked,
     * as melody makes it.
     */
    const getMelodyScore = (a, startPos, stopPos) => {

        const freqs = new Float64Array(NUM_FREQS);
        const magnitudes = a.fft.magnitudes;

        for (let pos = Math.trunc(startPos); pos < Math.trunc(stopPos); pos++) {

            if ((pos + 1) * NUM_FREQS >= magnitudes.length) break;

            if (pos < 0) continue;

            for (let f = 8; f < NUM_FREQS; f++) {
                freqs[f] += magnitudes[pos * NUM_FREQS + f] / 1000000;
            }
        }

        let sum = 0;
        let sumOfSquares = 0;

        for (let i = 0; i < NUM_FREQS; i++) {

            sum += freqs[i];
            sumOfSquares += freqs[i] * freqs[i];
        }

        const variance = (sumOfSquares - sum * sum / NUM_FREQS) / NUM_FREQS;

        return 0.0001 * variance / (stopPos - startPos);
    };

    // The phrase score, plus 1, at the extended beat, or 0 if there's none.
    const getPh = (a, beatIndex, numBeats) => {

        if (!a.extendedBeats.has(beatIndex)) return 0;

        const pos = a.extendedBeats.get(beatIndex);

        const beatLength = Continua.AnalysisLocalBeatLengths.beatLengthAt(a, pos);

        return getPhraseScore(a, pos, beatLength, numBeats) + 1;
    };

    return {
        getPhraseScore,
        getDownPhraseScore,
        getMelodyScore,
        getPh
    };
})();
