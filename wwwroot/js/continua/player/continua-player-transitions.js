/**
 * Schedules the transitions on the audio clock, all but the echo.
 */
Continua.PlayerTransitions = (() => {

    "use strict";

    const State = Continua.PlayerState;

    // The bass cut, in dB.
    const BASS_CUT = -36;

    // A curve rising from 0 to 1 (or falling from 1 to 0), with equal power across a crossfade.
    const fadeCurve = (rising) => {

        const curve = new Float32Array(64);

        for (let i = 0; i < 64; i++) {

            const x = i / 63;

            curve[i] = rising ? Math.sin(x * Math.PI / 2) : Math.cos(x * Math.PI / 2);
        }

        return curve;
    };

    const scheduleBeatmix = (outgoing, deck, transition, at) => {

        // The outgoing track's rate is held from here, so that its beats' times are known.
        outgoing.holdRate(at - 0.01);

        const locked = Continua.PlayerBeatLock.lockToBeats(outgoing, deck, transition, at);
        const beatLength = 60 / transition.tempo;

        // On the outgoing track's beats: the bass swaps half way through, on a bar line.
        const start = locked ? locked.times[0] : at;
        const end = locked ? locked.times[transition.beats] : at + transition.beats * beatLength;
        const middle = locked ? locked.times[transition.beats / 2] : at + transition.beats * beatLength / 2;
        at = start;

        deck.gain.gain.setValueAtTime(0, 0);
        deck.gain.gain.setValueCurveAtTime(fadeCurve(true), at, middle - at);

        deck.eq.gain.setValueAtTime(BASS_CUT, 0);
        deck.eq.gain.setValueAtTime(BASS_CUT, middle - 0.02);
        deck.eq.gain.linearRampToValueAtTime(0, middle + 0.02);

        outgoing.eq.gain.setValueAtTime(0, middle - 0.02);
        outgoing.eq.gain.linearRampToValueAtTime(BASS_CUT, middle + 0.02);

        outgoing.gain.gain.setValueAtTime(1, middle);
        outgoing.gain.gain.setValueCurveAtTime(fadeCurve(false), middle, end - middle);

        outgoing.stop(end + 0.05);

        // Beat by beat, its beats on the outgoing track's, or else at the planned rate.
        if (locked) {

            deck.start(at, locked.offset, locked.steps[0].rate);
            deck.setRates([...locked.steps, { t: end, rate: locked.steps[locked.steps.length - 1].rate }]);
        }
        else {

            deck.start(at, transition.offset, transition.rate);
        }

        // Back to its own tempo, gradually, once the outgoing track has gone.
        if (State.returnToOwnTempo && Math.abs(deck.rateAt(end) - 1) > 0.0005) {

            deck.rampRate(end, end + 32 * beatLength, 1);
        }

        transition.isBeatLocked = !!locked;

        transition.end = end;
    };

    const scheduleBrake = (outgoing, deck, transition, at) => {

        const length = 1.6;

        outgoing.rampRate(at, at + length, 0.05);
        outgoing.gain.gain.setValueAtTime(1, at + length * 0.6);
        outgoing.gain.gain.linearRampToValueAtTime(0, at + length);
        outgoing.stop(at + length + 0.05);

        const start = at + length * 0.85;

        deck.gain.gain.setValueAtTime(0, 0);
        deck.gain.gain.setValueAtTime(0, start);
        deck.gain.gain.linearRampToValueAtTime(1, start + 0.05);
        deck.start(start, transition.offset, 1);

        transition.end = at + length;
    };

    const scheduleFade = (outgoing, deck, transition, at) => {

        const length = transition.fadeLength || 8;

        outgoing.gain.gain.setValueAtTime(outgoing.gain.gain.value, at);
        outgoing.gain.gain.setValueCurveAtTime(fadeCurve(false), at, length);
        outgoing.stop(at + length + 0.05);

        const start = at + length * 0.6;

        deck.gain.gain.setValueAtTime(0, 0);
        deck.gain.gain.setValueCurveAtTime(fadeCurve(true), start, Math.min(1.5, length * 0.4));
        deck.start(start, transition.offset, 1);

        transition.end = at + length;
    };

    const scheduleSkip = (outgoing, deck, transition, at) => {

        outgoing.gain.gain.cancelScheduledValues(at);
        outgoing.gain.gain.setValueAtTime(outgoing.gain.gain.value, at);
        outgoing.gain.gain.linearRampToValueAtTime(0, at + 1.2);
        outgoing.stop(at + 1.25);

        deck.gain.gain.setValueAtTime(0, 0);
        deck.gain.gain.setValueAtTime(0, at + 0.2);
        deck.gain.gain.linearRampToValueAtTime(1, at + 0.5);
        deck.start(at + 0.2, transition.offset, 1);

        transition.end = at + 1.2;
    };

    return {
        scheduleBeatmix,
        scheduleBrake,
        scheduleFade,
        scheduleSkip
    };
})();
