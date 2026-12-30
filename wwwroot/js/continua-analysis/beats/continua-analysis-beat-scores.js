/**
 * BeatScoreCalculator and HasBeatScoreCalculator, how well beats fit the track's low-frequency peaks, and the scores
 * PosBpmTweaker compares.
 */
Continua.AnalysisBeatScores = (() => {

    "use strict";

    const { getMax, toInt } = Continua.AnalysisNumbers;

    /**
     * BeatScoreCalculator.GetScore32: 32 beats' worth of VLF scores.
     */
    const getBeatScore32 = (a, pos, beatLength) => {

        if (pos + beatLength * 32 >= a.fft.vlfScores.length) return 0;

        let sum = 0;

        for (let i = 0; i < 32; i++) {
            sum += a.fft.vlfScores[toInt(pos + beatLength * i)];
        }

        return sum;
    };

    /**
     * BeatScoreCalculator.GetScore: the VLF peaks on the PosBpm's beats.
     */
    const getBeatScore = (a, posBpm, numBeats) => {

        let sum = 0;

        for (let i = 0; i < numBeats; i++) {

            const pos = toInt(posBpm.startPos + posBpm.beatLength * i);

            sum += getMax(a.fft.vlfScores, pos - 1, 3);
        }

        return sum * a.sliceMagsMax * 0.00000003333;
    };

    /**
     * HasBeatScoreCalculator.GetScore: how much the beat score varies as the PosBpm is moved
     * through a quarter of a beat, which is a lot where there's a beat.  (BeatMap repeats this for
     * each low-accuracy beat length within a slice of the PosBpm's, but as the beat length isn't
     * used, the repetitions don't change it.)
     */
    const getHasBeatScore = (a, posBpm, numBeats) => {

        let num = 0;
        let sum = 0;
        let sumOfSquares = 0;

        for (let offset = 0; offset < Math.trunc(posBpm.beatLength * 0.25); offset++) {

            const score = getBeatScore(a, Continua.AnalysisPosBpm.moveBy(posBpm, offset), numBeats);

            sum += score;
            sumOfSquares += score * score;
            num++;
        }

        return num === 0 ? 0 : (sumOfSquares - sum * sum / num) / num;
    };

    const getTweakScore = (a, numBeats, beatLength, pos) => {

        let sum = 0;
        let num = 0;
        const scores = a.fft.magScores;

        for (let i = 0; i < numBeats; i++) {

            const index = toInt(pos + beatLength * i);

            if (index < 0) continue;

            if (index >= scores.length) break;

            sum += scores[index];
            num++;
        }

        return num <= 0 ? 0 : (sum / num) * 36 / num;
    };

    const getTweakScore2 = (a, numBeats, beatLength, pos) => {

        let sum = 0;
        let num = 0;
        const scores = a.fft.magScores;

        for (let i = 0; i < numBeats; i++) {

            const index = toInt(pos + beatLength * i);

            if (index < 0) continue;

            if (index >= scores.length) break;

            sum += getMax(scores, index - 1, 3);
            num++;
        }

        return num === 0 ? 0 : sum / num;
    };

    return {
        getBeatScore32,
        getHasBeatScore,
        getTweakScore,
        getTweakScore2
    };
})();
