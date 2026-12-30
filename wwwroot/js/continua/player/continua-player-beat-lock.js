/**
 * Keeps the incoming track's beats on the outgoing one's through a mix, however their tempos
 * change.
 */
Continua.PlayerBeatLock = (() => {

    "use strict";

    const { MAX_RATE_CHANGE } = Continua.PlayerTempo;

    /**
     * Gets where (seconds into the track) a beat is, by a beat index that may be fractional
     * (between beats, in step) or beyond the track's beats (carried on at the nearest 8 beats'
     * length).
     */
    const beatPosition = (beats, index) => {

        const last = beats.length - 1;

        if (index < 0) {
            return beats[0] + index * (beats[Math.min(8, last)] - beats[0]) / Math.min(8, last);
        }

        if (index > last) {
            return beats[last] +
                (index - last) * (beats[last] - beats[Math.max(0, last - 8)]) / Math.min(8, last);
        }

        const below = Math.floor(index);

        return below === index
            ? beats[below]
            : beats[below] + (index - below) * (beats[below + 1] - beats[below]);
    };

    // The beat index (fractional) of a position in the track, between the beats either side, or
    // beyond the track's beats as beatPosition has them.
    const beatIndexOf = (beats, position) => {

        let low = 0;
        let high = beats.length - 1;

        if (position <= beats[0]) {
            return (position - beats[0]) / (beats[0] - beatPosition(beats, -1));
        }

        if (position >= beats[high]) {
            return high +
                (position - beats[high]) / (beatPosition(beats, high + 1) - beats[high]);
        }

        while (high - low > 1) {

            const middle = (low + high) >> 1;

            if (beats[middle] <= position) {
                low = middle;
            }
            else {
                high = middle;
            }
        }

        return low + (position - beats[low]) / (beats[high] - beats[low]);
    };

    /**
     * Gets the incoming track's rate for each of the outgoing track's beats in a mix, so that
     * each of its beats lands on the outgoing one's, however either's own tempo changes: for
     * each beat, its stretch of the incoming track over the time the outgoing beat takes.  Or
     * null if either track's beats there aren't usable.
     *
     *  {Array} Steps of { t: when (the audio clock), rate }, one to a beat, and the
     *     times of the outgoing track's beats in the mix, from its first to its last.
     */
    const lockToBeats = (outgoing, deck, transition, at) => {

        const outBeats = outgoing.analysis?.beats;
        const inBeats = deck.analysis?.beats;

        if (!(outBeats?.length >= 16) || !(inBeats?.length >= 16)) return null;

        // The beats the mix starts on, in each track.
        const outFirst = Math.round(beatIndexOf(outBeats, outgoing.positionAt(at)));
        const inFirst = Math.round(beatIndexOf(inBeats, transition.offset));
        const multiple = transition.multiple || 1;

        // The incoming track's position for the outgoing track's kth beat of the mix: a beat to
        // a beat, or at half or double time, a beat to two or two to a beat.
        const inPosition = (k) => beatPosition(inBeats, inFirst + k / multiple);

        const times = [];

        for (let k = 0; k <= transition.beats; k++) {
            times.push(outgoing.timeAtPosition(beatPosition(outBeats, outFirst + k)));
        }

        const steps = [];

        for (let k = 0; k < transition.beats; k++) {

            const duration = times[k + 1] - times[k];
            const rate = (inPosition(k + 1) - inPosition(k)) / duration;

            // A beat that would need the incoming track far off its own speed is one wrongly
            // found: the mix is played at the planned rate instead.
            if (!(duration > 0) || !(Math.abs(rate - transition.rate) <= MAX_RATE_CHANGE)) {
                return null;
            }

            steps.push({ t: times[k], rate });
        }

        return { steps, times, offset: inPosition(0) };
    };

    return { beatPosition, lockToBeats };
})();
