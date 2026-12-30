/**
 * The beaty bits: the parts of the track with a beat, each a run of beats with the lengths between
 * them.
 */
Continua.AnalysisBeatyBits = (() => {

    "use strict";

    // A beaty bit: a run of beats, with the lengths between them.
    const createBeatyBit = (beats) => {

        const bit = { beats: Array.from(beats), beatLengths: [] };

        updateBeatLengths(bit);

        return bit;
    };

    const updateBeatLengths = (bit) => {

        bit.beatLengths = [];

        for (let i = 0; i < bit.beats.length - 1; i++) {
            bit.beatLengths.push(bit.beats[i + 1] - bit.beats[i]);
        }
    };

    const flatten = (beatyBits) => {

        const beats = [];

        for (const bit of beatyBits) {

            for (const beat of bit.beats) {
                beats.push(beat);
            }
        }

        return beats;
    };

    // Splits the beats into beaty bits wherever there's a gap of more than 1.5 beats.
    const beatyBitsFromBeats = (a) => {

        const bits = [];
        let current = null;

        for (let i = 0; i < a.beats.length; i++) {

            if (i === 0 || a.beats[i] - a.beats[i - 1] >= a.roughBeatLength * 1.5) {

                if (current) bits.push(createBeatyBit(current));

                current = [];
            }

            current.push(a.beats[i]);
        }

        if (current && current.length) bits.push(createBeatyBit(current));

        return bits;
    };

    return {
        createBeatyBit,
        updateBeatLengths,
        flatten,
        beatyBitsFromBeats
    };
})();
