/**
 * StartOfBeatyBitDetector and the first stage of BeatDetector: finds the beaty bits, 4 beats at a
 * time.
 */
Continua.AnalysisBeatyBitsFinding = (() => {

    "use strict";

    const { toInt } = Continua.AnalysisNumbers;

    const getStartOfNextBeatyBit = (a, startPos) => {

        const vlfScores = a.fft.vlfScores;

        for (let pos = startPos; pos < a.trackLength; pos++) {

            if (vlfScores[pos] >= a.beatyBitThreshold) {

                const beatLength = a.initialBeatLength;
                const posBpm = Continua.AnalysisPosBpmTweaker.tweakPosBpm(
                    a,
                    Continua.AnalysisPosBpm.create(beatLength, pos, pos + beatLength * 128),
                    beatLength * 0.25);

                if (posBpm !== null) return toInt(posBpm.startPos);
            }
        }

        return null;
    };

    const calculateBeatyBits = (a) => {

        const OVERLAP_START = 4;
        const OVERLAP_STOP = 32;
        const BEATS_PER = 4;

        const beatyBits = [];
        const first = getStartOfNextBeatyBit(a, 0);

        if (first === null) throw Continua.AnalysisFailure.create("No beat found");

        let beatLength = a.initialBeatLength;
        let posBpm = Continua.AnalysisPosBpmTweaker.tweakPosBpm(
            a,
            Continua.AnalysisPosBpm.create(beatLength, first, first + beatLength * 128),
            beatLength * 0.25);

        if (posBpm === null) throw Continua.AnalysisFailure.create("No beat found");

        let pos = posBpm.startPos;

        beatLength = posBpm.beatLength;

        let numNoBeat = 0;
        let beats = [];

        while (pos < a.trackLength) {

            if (pos + beatLength * 8 >= a.trackLength) break;

            if (numNoBeat >= 4) {

                if (beats.length) beatyBits.push(Continua.AnalysisBeatyBits.createBeatyBit(beats));

                beats = [];

                const next = getStartOfNextBeatyBit(a, Math.trunc(pos));

                if (next === null) break;

                pos = next;
                numNoBeat = 0;
                continue;
            }

            let overlapStart = OVERLAP_START;
            let overlapStop = OVERLAP_STOP;
            let shiftAmount = 0;

            posBpm = Continua.AnalysisPosBpm.create(
                beatLength,
                pos - beatLength * overlapStart,
                pos + beatLength * overlapStop);

            while (posBpm.startPos < 0) {

                overlapStart--;
                overlapStop++;
                shiftAmount++;

                posBpm = Continua.AnalysisPosBpm.create(
                    beatLength,
                    pos - beatLength * overlapStart,
                    pos + beatLength * overlapStop);
            }

            while (posBpm.stopPos >= a.trackLength) {

                overlapStart++;
                overlapStop--;
                shiftAmount--;

                posBpm = Continua.AnalysisPosBpm.create(
                    beatLength,
                    pos - beatLength * overlapStart,
                    pos + beatLength * overlapStop);
            }

            const tweaked = Continua.AnalysisPosBpmTweaker.tweakPosBpm(a, posBpm, beatLength * 0.1);

            let isUncertainTweak = tweaked === null;

            if (!isUncertainTweak) {

                const startPos = tweaked.startPos - shiftAmount * tweaked.beatLength;
                const score = Continua.AnalysisBeatScores.getTweakScore(
                    a,
                    Continua.AnalysisPosBpm.getLengthInBeats(tweaked),
                    tweaked.beatLength,
                    startPos);

                if (score < 0.049) isUncertainTweak = true;
            }

            if (isUncertainTweak) {

                pos += beatLength;
                numNoBeat++;
            }
            else {

                posBpm = tweaked;
                beatLength = posBpm.beatLength;
                pos = Continua.AnalysisPosBpm.getBeat(posBpm, overlapStart);

                for (let i = -numNoBeat; i < BEATS_PER; i++) {
                    beats.push(pos + i * beatLength);
                }

                pos += BEATS_PER * beatLength;
                numNoBeat = 0;
            }
        }

        if (beats.length >= 16) beatyBits.push(Continua.AnalysisBeatyBits.createBeatyBit(beats));

        if (beatyBits.length === 0) throw Continua.AnalysisFailure.create("No beat found");

        return beatyBits;
    };

    return { calculateBeatyBits };
})();
