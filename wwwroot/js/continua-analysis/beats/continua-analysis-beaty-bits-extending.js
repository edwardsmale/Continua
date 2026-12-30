/**
 * The next stages of BeatDetector: puts right the beaty bits that are on the off-beats, and extends
 * each back and forward along the low-frequency peaks.
 */
Continua.AnalysisBeatyBitsExtending = (() => {

    "use strict";

    const { getMax, getMaxIndex, toInt, toSeconds } = Continua.AnalysisNumbers;

    /**
     * Moves the beaty bits that are on the off-beat by half a beat: those whose low-frequency
     * scores are higher half way between their beats than on them.
     */
    const correctOffBeatBeatyBits = (a) => {

        for (const bit of a.beatyBits) {

            let onBeatScore = 0;
            let offBeatScore = 0;

            for (let j = 0; j < bit.beats.length - 1; j++) {

                onBeatScore += getMax(a.fft.lfScores, bit.beats[j] - 1, 3);
                offBeatScore += getMax(
                    a.fft.lfScores,
                    bit.beats[j] + bit.beatLengths[j] * 0.5 - 3,
                    7);
            }

            if (Math.abs(offBeatScore - onBeatScore) < onBeatScore * 0.005) {

                a.warnings.push("Not sure about the off-beats at " +
                    toSeconds(bit.beats[0]).toFixed(1) + " s");
                continue;
            }

            if (offBeatScore > onBeatScore * 1.06) {

                const last = bit.beats.length - 1;

                for (let j = 0; j < last; j++) {
                    bit.beats[j] += bit.beatLengths[j] * 0.5;
                }

                bit.beats[last] += bit.beatLengths[last - 1] * 0.5;
                Continua.AnalysisBeatyBits.updateBeatLengths(bit);
            }
        }
    };

    /**
     * Extends each beaty bit back along the VLF peaks, to the end of the one before, and then
     * starts it on its downbeat: the beat (taken four at a time) with the highest phrase score
     * and VLF peak, unless the first bit starts at the very start of the track with a strong beat.
     */
    const extendBeatyBitsStart = (a) => {

        let endOfLastBeatyBit = 0;

        for (let i = 0; i < a.beatyBits.length; i++) {

            const bit = a.beatyBits[i];

            let pos = bit.beats[0];
            let posMin = bit.beats[0];
            let posMax = bit.beats[0];
            let beatLength = Continua.AnalysisLocalBeatLengths.beatLengthAt(a, bit.beats[0]);

            const stop = i === 0 ? 0 : endOfLastBeatyBit + beatLength * 0.5;

            while (true) {

                beatLength = Continua.AnalysisLocalBeatLengths.beatLengthAt(a, pos);
                pos -= beatLength;

                if (pos <= stop) break;

                posMin -= a.minBeatLength;
                posMax -= a.maxBeatLength;

                const threshold = Math.abs(posMin - posMax) < beatLength * 0.25 ? 6 : 14;

                if (getMax(a.fft.vlfScores, pos - 2, 4) < threshold) continue;

                const newPos = getMaxIndex(a.fft.vlfScores, pos - 2, 4);

                if (newPos !== toInt(pos)) pos = newPos;

                let q = bit.beats[0];
                const beatsApart = toInt((q - pos) / beatLength);

                if (beatsApart <= 0) continue;

                beatLength = (q - pos) / beatsApart;

                while (true) {

                    q -= beatLength;

                    if (q < pos + beatLength * 0.5) break;

                    bit.beats.unshift(q);
                }

                bit.beats.unshift(pos);
            }

            Continua.AnalysisBeatyBits.updateBeatLengths(bit);

            const length = a.initialBeatLength;
            let assumeFirstBeatIsDownBeat = false;

            if (i === 0 && bit.beats[0] < length * 4 && bit.beatLengths.length) {

                const hasBeatScore = Continua.AnalysisBeatScores.getHasBeatScore(
                    a,
                    Continua.AnalysisPosBpm.create(bit.beatLengths[0], bit.beats[0]),
                    32);

                if (hasBeatScore >= 14000) assumeFirstBeatIsDownBeat = true;
            }

            if (!assumeFirstBeatIsDownBeat) {

                let bestScore = 0;
                let bestBeatIndex = 0;

                for (let j = 0; j < bit.beats.length - 4; j++) {

                    const phraseScore = Continua.AnalysisPhraseScores.getDownPhraseScore(
                        a,
                        bit.beats[j],
                        bit.beatLengths[j],
                        1);
                    const vlf = getMax(a.fft.vlfScores, bit.beats[j] - 5, 11);
                    const score = phraseScore * vlf;

                    if (score > bestScore) {

                        bestScore = score;
                        bestBeatIndex = j;
                    }
                }

                bestBeatIndex %= 4;

                if (bestBeatIndex !== 0) bit.beats.splice(0, bestBeatIndex);
            }

            Continua.AnalysisBeatyBits.updateBeatLengths(bit);

            endOfLastBeatyBit = bit.beats[bit.beats.length - 1];
        }
    };

    /**
     * Extends each beaty bit forward along the VLF peaks, to the start of the one after, and the
     * last to the end of the track if it's within 8 beats of it.
     */
    const extendBeatyBitsEnd = (a) => {

        let startOfNextBeatyBit = a.trackLength;

        for (let i = a.beatyBits.length - 1; i >= 0; i--) {

            const bit = a.beatyBits[i];
            const lastOf = () => bit.beats[bit.beats.length - 1];

            let pos = lastOf();
            let posMin = pos;
            let posMax = pos;
            let beatLength = Continua.AnalysisLocalBeatLengths.beatLengthAt(a, pos);

            const stop = i === a.beatyBits.length - 1
                ? a.trackLength
                : startOfNextBeatyBit - beatLength * 0.5;

            while (true) {

                beatLength = Continua.AnalysisLocalBeatLengths.beatLengthAt(a, pos);
                pos += beatLength;

                if (pos >= stop) break;

                posMin += a.minBeatLength;
                posMax += a.maxBeatLength;

                const threshold = Math.abs(posMin - posMax) < beatLength * 0.25 ? 6 : 14;

                if (getMax(a.fft.vlfScores, pos - 2, 4) < threshold) break;

                const newPos = getMaxIndex(a.fft.vlfScores, pos - 2, 4);

                if (newPos !== toInt(pos)) pos = newPos;

                let q = lastOf();
                const beatsApart = toInt((pos - q) / beatLength);

                if (beatsApart <= 0) break;

                beatLength = (pos - q) / beatsApart;

                // BeatMap adds the found beat before those between; they're sorted here instead,
                // so that the beats stay in order.
                const between = [];

                while (true) {

                    q += beatLength;

                    if (q >= pos - beatLength * 0.5) break;

                    between.push(q);
                }

                for (const beat of between) {
                    bit.beats.push(beat);
                }

                bit.beats.push(pos);
            }

            Continua.AnalysisBeatyBits.updateBeatLengths(bit);

            startOfNextBeatyBit = bit.beats[0];
        }

        const finalBit = a.beatyBits[a.beatyBits.length - 1];
        let finalBeatPos = finalBit.beats[finalBit.beats.length - 1];
        const finalBeatLength = Continua.AnalysisLocalBeatLengths.beatLengthAt(a, finalBeatPos);

        if (a.trackLength - finalBeatPos <= finalBeatLength * 8) {

            while (true) {

                finalBeatPos += finalBeatLength;

                if (finalBeatPos >= a.trackLength) break;

                finalBit.beats.push(finalBeatPos);
            }

            Continua.AnalysisBeatyBits.updateBeatLengths(finalBit);
        }
    };

    return { correctOffBeatBeatyBits, extendBeatyBitsStart, extendBeatyBitsEnd };
})();
