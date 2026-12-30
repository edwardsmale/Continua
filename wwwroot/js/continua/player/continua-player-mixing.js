/**
 * Schedules a beatmix's fades, filters and cuts on the audio clock, in each style (see
 * Continua.PlayerMixStyles).
 *
 * Each is given the two decks; the transition; and timeAt, which gets the time of a beat of the
 * mix.
 */
Continua.PlayerMixing = (() => {

    "use strict";

    // The bass cut, in dB.
    const BASS_CUT = -36;

    // The incoming track's high-pass filter, in Hz, as it comes in, and just before it drops.
    const FILTER_START = 2000;
    const FILTER_END = 400;

    // A curve rising from 0 to 1 (or falling from 1 to 0), with equal power across a crossfade.
    const fadeCurve = (rising) => {

        const curve = new Float32Array(64);

        for (let i = 0; i < 64; i++) {

            const x = i / 63;

            curve[i] = rising ? Math.sin(x * Math.PI / 2) : Math.cos(x * Math.PI / 2);
        }

        return curve;
    };

    // Changes a value from one to another just before a time, so that a beat there is heard whole.
    const switchValue = (param, time, from, to) => {

        param.setValueAtTime(from, time - 0.012);
        param.linearRampToValueAtTime(to, time - 0.004);
    };

    // Swaps the bass at a time: the outgoing track's is cut, and the incoming one's let in.
    const swapBass = (outgoing, deck, time) => {

        deck.eq.gain.setValueAtTime(BASS_CUT, 0);
        deck.eq.gain.setValueAtTime(BASS_CUT, time - 0.02);
        deck.eq.gain.linearRampToValueAtTime(0, time + 0.02);

        outgoing.eq.gain.setValueAtTime(0, time - 0.02);
        outgoing.eq.gain.linearRampToValueAtTime(BASS_CUT, time + 0.02);
    };

    const fadeIn = (deck, from, to) => {

        deck.gain.gain.setValueAtTime(0, 0);
        deck.gain.gain.setValueCurveAtTime(fadeCurve(true), from, to - from);
    };

    const fadeOut = (outgoing, from, to) => {

        outgoing.gain.gain.setValueAtTime(1, from);
        outgoing.gain.gain.setValueCurveAtTime(fadeCurve(false), from, to - from);
    };

    const blend = (outgoing, deck, { beats }, timeAt) => {

        const middle = timeAt(beats / 2);

        fadeIn(deck, timeAt(0), middle);
        swapBass(outgoing, deck, middle);
        fadeOut(outgoing, middle, timeAt(beats));
    };

    const filter = (outgoing, deck, { beats, drop }, timeAt) => {

        const start = timeAt(0);
        const dropTime = timeAt(drop);
        const frequency = deck.highPass.frequency;

        fadeIn(deck, start, timeAt(drop / 2));

        // Slowly down as the drop nears, and then out of the way at once.
        frequency.setValueAtTime(FILTER_START, 0);
        frequency.setValueAtTime(FILTER_START, start);
        frequency.exponentialRampToValueAtTime(FILTER_END, dropTime - 0.02);
        frequency.exponentialRampToValueAtTime(Continua.Deck.HIGH_PASS_OFF, dropTime);

        swapBass(outgoing, deck, dropTime);
        fadeOut(outgoing, dropTime, timeAt(beats));
    };

    const stabs = (outgoing, deck, { beats, stabs: list }, timeAt) => {

        const gain = deck.gain.gain;
        const middle = timeAt(beats / 2);

        gain.setValueAtTime(0, 0);

        for (const { from, to } of list) {

            switchValue(gain, timeAt(from), 0, 1);
            gain.setValueAtTime(1, timeAt(to) - 0.06);
            gain.linearRampToValueAtTime(0, timeAt(to) - 0.02);
        }

        // Brought in over the bar before half way.
        gain.setValueAtTime(0, timeAt(beats / 2 - 4));
        gain.linearRampToValueAtTime(1, middle);

        swapBass(outgoing, deck, middle);
        fadeOut(outgoing, middle, timeAt(beats));
    };

    const cuts = (outgoing, deck, { cuts: list }, timeAt) => {

        deck.gain.gain.setValueAtTime(0, 0);

        list.forEach((beat, i) => {

            const heard = i % 2 === 0 ? 1 : 0;

            switchValue(deck.gain.gain, timeAt(beat), 1 - heard, heard);
            switchValue(outgoing.gain.gain, timeAt(beat), heard, 1 - heard);
        });
    };

    const STYLES = { blend, filter, stabs, cuts };

    const schedule = (outgoing, deck, transition, timeAt) =>
        STYLES[transition.style](outgoing, deck, transition, timeAt);

    return { fadeCurve, schedule };
})();
