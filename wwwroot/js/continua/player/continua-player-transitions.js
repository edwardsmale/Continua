/**
 * Schedules the transitions on the audio clock, all but the echo.
 */
Continua.PlayerTransitions = (() => {

    "use strict";

    const { fadeCurve } = Continua.PlayerMixing;

    const State = Continua.PlayerState;

    const scheduleBeatmix = (outgoing, deck, transition, at) => {

        // The outgoing track's rate is held from here, so that its beats' times are known.
        outgoing.holdRate(at - 0.01);

        const locked = Continua.PlayerBeatLock.lockToBeats(outgoing, deck, transition, at);
        const beatLength = 60 / transition.tempo;

        // The time of a beat of the mix, on the outgoing track's beats, or between two of them.
        const timeAt = (beat) => {

            if (!locked) return at + beat * beatLength;

            const below = Math.min(Math.floor(beat), transition.beats - 1);

            return locked.times[below] +
                (beat - below) * (locked.times[below + 1] - locked.times[below]);
        };

        const start = timeAt(0);
        const end = timeAt(transition.beats);

        Continua.PlayerMixing.schedule(outgoing, deck, transition, timeAt);
        Continua.PlayerMixStyles.markUsed(transition.style);

        outgoing.stop(end + 0.05);

        // Beat by beat, its beats on the outgoing track's, or else at the planned rate.
        if (locked) {

            deck.start(
                start,
                locked.offset,
                locked.steps[0].rate,
                locked.steps.concat({ t: end, rate: locked.steps[locked.steps.length - 1].rate }));
        }
        else {
            deck.start(start, transition.offset, transition.rate);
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
