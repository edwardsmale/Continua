/**
 * The last stages of BeatDetector: fills the gaps between the beaty bits, makes them whole bars,
 * and carries the beats on before the first and after the last.
 */
Continua.AnalysisBeatsFilling = (() => {

    "use strict";

    const { maxOf, toInt } = Continua.AnalysisNumbers;

    const addBeats = (list, start, stop, beatLength) => {

        for (let pos = start; pos + beatLength * 0.5 < stop; pos += beatLength) {
            list.push(pos);
        }
    };

    /**
     * GapFiller.FillGapsBetweenBeats: fills the gaps between beats with beats, evenly, or, for a
     * gap of 16 beats or more, with the number of beats that best fits the magnitude scores, if
     * any fits well.
     */
    const fillGapsBetweenBeats = (a) => {

        const beats = a.beats;
        const filled = [beats[0], beats[1]];

        for (let i = 2; i < beats.length; i++) {

            const next = beats[i];
            const prev = beats[i - 1];

            let beatsApart = toInt((next - prev) / a.initialBeatLength);

            if (beatsApart > 1) {

                beatsApart = toInt((next - prev) /
                    Continua.AnalysisLocalBeatLengths.beatLengthAt(a, prev));

                if (beatsApart < 16) {

                    const beatLength = (next - prev) / beatsApart;

                    addBeats(filled, prev + beatLength, next, beatLength);
                }
                else {

                    let zeroScore = 0;
                    let zeroBeatLength = 0;
                    let bestBeatLength = a.initialBeatLength;
                    let bestScore = -Number.MAX_VALUE;

                    const d = Math.trunc(beatsApart / 16);

                    for (let numBeats = beatsApart - d; numBeats <= beatsApart + d; numBeats++) {

                        if (numBeats < 1) continue;

                        const beatLength = (next - prev) / numBeats;
                        const score = Continua.AnalysisBeatScores.getTweakScore2(
                            a,
                            numBeats,
                            beatLength,
                            prev + beatLength);

                        if (score > bestScore) {

                            bestScore = score;
                            bestBeatLength = beatLength;
                        }

                        if (numBeats === beatsApart) {

                            zeroScore = score;
                            zeroBeatLength = beatLength;
                        }
                    }

                    if (bestScore >= 0.2) {

                        if (zeroScore * 1.5 >= bestScore) bestBeatLength = zeroBeatLength;

                        addBeats(filled, prev + bestBeatLength, next, bestBeatLength);
                    }
                }
            }

            filled.push(next);
        }

        return filled;
    };

    /**
     * GapFiller.FillWholeBarsBetweenBeats: fills each gap left between the (now whole-bar) beaty
     * bits with whole bars of beats.
     */
    const fillWholeBarsBetweenBeats = (a) => {

        const beats = a.beats;
        const filled = [beats[0], beats[1]];

        for (let i = 2; i < beats.length; i++) {

            const next = beats[i];
            const prev = beats[i - 1];

            if (toInt((next - prev) / a.initialBeatLength) > 1) {

                const bl = 0.5 * (Continua.AnalysisLocalBeatLengths.beatLengthAt(a, next) +
                    Continua.AnalysisLocalBeatLengths.beatLengthAt(a, prev));
                const beatsApart = toInt((next - prev) / bl / 4) * 4 + 1;
                const beatLength = (next - prev) / beatsApart;

                addBeats(filled, prev + beatLength, next, beatLength);
            }

            filled.push(next);
        }

        return filled;
    };

    // Ends each beaty bit but the last on a whole bar.
    const roundBeatyBitsToWholeBars = (a) => {

        for (let i = 0; i < a.beatyBits.length - 1; i++) {

            const bit = a.beatyBits[i];
            const remove = bit.beats.length % 4;

            if (remove) bit.beats.splice(bit.beats.length - remove, remove);

            Continua.AnalysisBeatyBits.updateBeatLengths(bit);
        }

        a.beatyBits = a.beatyBits.filter(bit => bit.beats.length > 0);
    };

    /**
     * The beats by index, including up to 16 (a whole number of bars) before the first and 16
     * after the last, at the first and last 32 beats' average length, within the track.
     *
     * (BeatMap's loop for those after the last ran only while the index was at most 16, so added
     * none to any track of more than 16 beats; this adds them, as DetermineRightPhrase expects.)
     */
    const generateExtendedBeats = (a) => {

        const beats = a.beats;
        const extended = new Map();

        if (beats.length < 33) throw Continua.AnalysisFailure.create("Not enough beats");

        let bl = (beats[32] - beats[0]) / 32;
        let ps = beats[0];
        let before = [];

        for (let ix = -1; ix >= -16; ix--) {

            ps -= bl;

            if (ps < 0) break;

            before.push([ix, ps]);
        }

        // A whole number of bars before.
        before = before.slice(0, before.length - before.length % 4);

        for (const [ix, value] of before.reverse()) {
            extended.set(ix, value);
        }

        beats.forEach((beat, index) => extended.set(index, beat));

        bl = (beats[beats.length - 1] - beats[beats.length - 33]) / 32;
        ps = beats[beats.length - 1];

        for (let ix = beats.length; ix <= beats.length - 1 + 16; ix++) {

            ps += bl;

            if (ps >= a.trackLength) break;

            extended.set(ix, ps);
        }

        a.extendedBeats = extended;
        a.extendedFirst = before.length ? -before.length : 0;
        a.extendedLast = maxOf(extended.keys());
    };

    return {
        fillGapsBetweenBeats,
        fillWholeBarsBetweenBeats,
        roundBeatyBitsToWholeBars,
        generateExtendedBeats
    };
})();
