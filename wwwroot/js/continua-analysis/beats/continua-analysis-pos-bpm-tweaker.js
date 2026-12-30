/**
 * PosBpmTweaker: moves a run of beats, and changes its beat length, to fit the track best.
 */
Continua.AnalysisPosBpmTweaker = (() => {

    "use strict";

    const { getBeatLength } = Continua.AnalysisNumbers;

    /**
     * Finds the start position (within posRange of the PosBpm's) and beat length (within
     * bpmRange BPM of its) that best fit the magnitude scores, or null if there are none to try.
     */
    const tweakPosBpm = (a, posBpm, posRange, bpmRange) => {

        bpmRange = bpmRange === undefined ? 4 : bpmRange;

        const leftPos = posBpm.startPos - posRange;
        const rightPos = posBpm.startPos + posRange;
        const numBeats = Continua.AnalysisPosBpm.getLengthInBeats(posBpm);
        const lengths = Continua.AnalysisBeatLengths.get("Medium");

        const startBeatLength = getBeatLength(Continua.AnalysisPosBpm.getBpm(posBpm) + bpmRange);
        const stopBeatLength = getBeatLength(Continua.AnalysisPosBpm.getBpm(posBpm) - bpmRange);

        let index = Continua.AnalysisBeatLengths.getStartIndex(lengths, startBeatLength);

        let bestScore = -Number.MAX_VALUE;
        let bestPos = posBpm.startPos;
        let bestBeatLength = posBpm.beatLength;

        while (index < lengths.length) {

            const beatLength = lengths[index++];

            if (beatLength >= stopBeatLength) break;

            const r = Math.min(rightPos, a.fft.lfScores.length - beatLength * 8);

            for (let pos = leftPos; pos <= r; pos++) {

                const score = Continua.AnalysisBeatScores.getTweakScore(
                    a,
                    numBeats,
                    beatLength,
                    pos);

                if (score > bestScore) {

                    bestScore = score;
                    bestPos = pos;
                    bestBeatLength = beatLength;
                }
            }
        }

        if (bestScore === -Number.MAX_VALUE) return null;

        return Continua.AnalysisPosBpm.create(
            bestBeatLength,
            bestPos,
            bestPos + bestBeatLength * numBeats);
    };

    return { tweakPosBpm };
})();
