/**
 * A deck: a track playing, its decoded audio played from an offset at a rate, through a low-shelf
 * EQ, a high-pass filter, a gain, and the mixer's fader (see Continua.PlayerMixer).
 *
 * It keeps the rate's schedule, so it can say where in the track it will be at any moment, and when
 * it will reach any point in it: everything is scheduled on the audio clock, so the beats of two
 * decks line up to the sample.
 */
Continua.Deck = (() => {

    "use strict";

    // The high-pass filter's frequency (Hz) while it's not in use: too low to hear.
    const HIGH_PASS_OFF = 10;

    // The rate's schedule is a list of segments: each from the time t0, at the position p0, to the
    // time t1, its rate changing steadily from r0 to r1.
    const isSteady = (segment) => segment.t1 === Infinity || segment.r1 === segment.r0;

    const positionIn = (segment, t) => {

        const dt = t - segment.t0;

        if (isSteady(segment)) return segment.p0 + segment.r0 * dt;

        const span = segment.t1 - segment.t0;

        return segment.p0 + segment.r0 * dt + 0.5 * (segment.r1 - segment.r0) / span * dt * dt;
    };

    const rateIn = (segment, t) => {

        if (isSteady(segment)) return segment.r0;

        const fraction = Math.min(1, Math.max(0, (t - segment.t0) / (segment.t1 - segment.t0)));

        return segment.r0 + (segment.r1 - segment.r0) * fraction;
    };

    const create = (trackId, buffer, analysis) => {

        const { context, master } = Continua.PlayerAudio;
        const eq = context.createBiquadFilter();
        const highPass = context.createBiquadFilter();
        const gain = context.createGain();
        const fader = context.createGain();

        eq.type = "lowshelf";
        eq.frequency.value = 250;
        eq.gain.value = 0;
        eq.connect(highPass);

        highPass.type = "highpass";
        highPass.frequency.value = HIGH_PASS_OFF;
        highPass.connect(gain);
        gain.connect(fader);
        fader.connect(master);

        let segments = [];

        const deck = {
            trackId,
            analysis,
            duration: buffer.duration,
            eq,
            highPass,
            gain,
            fader,
            source: null,
            stopTime: Infinity,
            // Which side of the mixer it's on: 0 for the left, or 1 for the right.
            side: 0,
            // The beat index the clicks have been scheduled up to.
            clickedUpTo: -1
        };

        /**
         * Starts the track at the given time, from the given offset (seconds into it), at the
         * given rate, or by steps of it (see setRates).  An offset before the track's start is
         * silent until it gets there.
         */
        const start = (when, offset, rate, steps = null) => {

            const source = context.createBufferSource();

            source.buffer = buffer;
            source.playbackRate.setValueAtTime(rate, 0);
            source.connect(eq);
            source.onended = () => {

                if (deck.source === source) Continua.PlayerDecks.deckEnded(deck);
            };

            segments = [{ t0: when, p0: offset, r0: rate, t1: Infinity, r1: rate }];
            deck.source = source;
            deck.stopTime = Infinity;
            deck.clickedUpTo = deck.analysis ? beatIndexAtPosition(offset) - 1 : -1;

            if (steps) setRates(steps);

            source.start(offset < 0 ? timeAtPosition(0) : when, Math.max(0, offset));
        };

        const stop = (when) => {

            deck.stopTime = Math.min(deck.stopTime, when);

            try {

                deck.source?.stop(when);
            }
            catch (error) {

                // Already stopped.
            }
        };

        /**
         * Takes the deck's nodes away, after it has stopped.
         */
        const dispose = () => {

            stop(0);
            deck.source?.disconnect();
            fader.disconnect();
            deck.source = null;
        };

        const segmentAt = (t) => {

            let segment = segments[0];

            for (const candidate of segments) {

                if (candidate.t0 <= t) segment = candidate;
            }

            return segment;
        };

        /**
         * Gets where in the track (seconds) the deck is, or will be, at the audio clock's time t.
         */
        const positionAt = (t) => segments.length === 0
            ? 0
            : positionIn(segmentAt(t), Math.min(t, deck.stopTime));

        /**
         * Gets the deck's rate at the audio clock's time t.
         */
        const rateAt = (t) => rateIn(segmentAt(t), t);

        /**
         * Gets the audio clock's time at which the deck reaches the position (seconds into the
         * track), or Infinity if it never will.
         */
        const timeAtPosition = (position) => {

            for (let i = 0; i < segments.length; i++) {

                const segment = segments[i];
                const endPosition = segment.t1 === Infinity
                    ? Infinity
                    : positionIn(segment, segment.t1);

                if (position > endPosition && i < segments.length - 1) continue;

                const p = position - segment.p0;

                if (isSteady(segment)) {
                    return segment.r0 > 0 ? segment.t0 + p / segment.r0 : Infinity;
                }

                // p = r0 * dt + 0.5 * k * dt^2, for the ramp's slope k.
                const k = (segment.r1 - segment.r0) / (segment.t1 - segment.t0);
                const discriminant = segment.r0 * segment.r0 + 2 * k * p;

                if (discriminant < 0) return Infinity;

                return segment.t0 + (-segment.r0 + Math.sqrt(discriminant)) / k;
            }

            return Infinity;
        };

        // Ends the schedule at the time from, for new segments to follow.
        const cutSegments = (from) => {

            segments = segments.filter(segment => segment.t0 < from);

            const last = segments[segments.length - 1];

            if (last) {

                last.r1 = rateIn(last, from);
                last.t1 = from;
            }
        };

        /**
         * Changes the rate steadily from what it is at `from` to `rate` at `to`.
         */
        const rampRate = (from, to, rate) => {

            const startRate = rateAt(from);
            const ramp = { t0: from, p0: positionAt(from), r0: startRate, t1: to, r1: rate };
            const param = deck.source.playbackRate;

            cutSegments(from);
            segments.push(
                ramp,
                {
                    t0: to,
                    p0: positionIn(ramp, to),
                    r0: rate,
                    t1: Infinity,
                    r1: rate
                });

            param.cancelScheduledValues(from);
            param.setValueAtTime(startRate, from);
            param.linearRampToValueAtTime(rate, to);
        };

        /**
         * Plays at each step's rate from its time until the next step's (and the last's from then
         * on), replacing any change after the first.
         */
        const setRates = (steps) => {

            const from = steps[0].t;
            const param = deck.source.playbackRate;
            let position = positionAt(from);

            cutSegments(from);
            param.cancelScheduledValues(from);

            steps.forEach((step, i) => {

                const until = i + 1 < steps.length ? steps[i + 1].t : Infinity;

                segments.push(
                    { t0: step.t, p0: position, r0: step.rate, t1: until, r1: step.rate });
                param.setValueAtTime(step.rate, step.t);

                if (until !== Infinity) position += step.rate * (until - step.t);
            });
        };

        /**
         * Holds the rate from `from` at what it is then, cancelling any change after.
         */
        const holdRate = (from) => rampRate(from, from + 0.001, rateAt(from));

        // The index of the first beat at or after the position, of the track's, or of others.
        const beatIndexAtPosition = (position, beats = deck.analysis?.beats || []) => {

            let low = 0;
            let high = beats.length;

            while (low < high) {

                const middle = (low + high) >> 1;

                if (beats[middle] < position) {
                    low = middle + 1;
                }
                else {
                    high = middle;
                }
            }

            return low;
        };

        // The tempo the deck is playing at, at the audio clock's time t, from its local BPM.
        const tempoAt = (t) => {

            const beats = deck.analysis?.beats;

            if (!beats?.length) return null;

            const index = Math.min(
                beats.length - 2,
                Math.max(1, beatIndexAtPosition(positionAt(t))));
            const from = Math.max(0, index - 8);
            const to = Math.min(beats.length - 1, index + 8);
            const beatLength = (beats[to] - beats[from]) / (to - from);

            return 60 / beatLength * rateAt(t);
        };

        return Object.assign(
            deck,
            {
                start,
                stop,
                dispose,
                positionAt,
                rateAt,
                timeAtPosition,
                rampRate,
                setRates,
                holdRate,
                beatIndexAtPosition,
                tempoAt
            });
    };

    return { HIGH_PASS_OFF, create };
})();
