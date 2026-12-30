/**
 * Where the kick drum comes back after a gap, which is nearly always on a phrase start.
 */
Continua.AnalysisKickReturns = (() => {

    "use strict";

    const { getMedian, maxOf } = Continua.AnalysisNumbers;

    // For the kicks to drop out and return: how many beats they must be steady for on both sides,
    // how many they may be out for, the least they must thump (see getThump), how many times
    // stronger they may be on one side than the other, and how much of that there may be on the
    // beats without them, and must be on those with them.
    const KICK_RETURN_BEATS = 16;
    const MIN_KICK_GAP = 2;
    const MAX_KICK_GAP = 8;
    const MIN_RETURN_THUMP = 1;
    const MAX_RETURN_CHANGE = 2;
    const KICK_GAP_SHARE = 0.25;
    const KICK_PRESENT_SHARE = 0.4;

    /**
     * Gets the beats that the kicks return on after dropping out: with a kick on each of the
     * KICK_RETURN_BEATS beats before they do and from then on (but for one, perhaps), and none on
     * the 2 beats or more between.  They nearly always return at the start of a phrase, or else
     * halfway through one, to the beat.
     *
     * @param {number[]} beats - The beats, on their kicks (see getBeatsOnKicks).
     */
    const getKickReturns = (beats, envelopes) => {

        const thumps = beats.map(beat => Continua.AnalysisKickMeasures.getThump(envelopes, [beat]));
        const returns = [];

        for (let gap = MIN_KICK_GAP; gap <= MAX_KICK_GAP; gap++) {

            for (let index = gap + KICK_RETURN_BEATS; index + KICK_RETURN_BEATS <= beats.length;
                index++) {

                const before = thumps.slice(index - gap - KICK_RETURN_BEATS, index - gap);
                const between = thumps.slice(index - gap, index);
                const after = thumps.slice(index, index + KICK_RETURN_BEATS);
                const typical = Math.min(getMedian(before), getMedian(after));

                // Not where they come back much weaker or stronger, which is another sound.
                if (typical * MAX_RETURN_CHANGE < Math.max(getMedian(before), getMedian(after))) {
                    continue;
                }

                if (typical < MIN_RETURN_THUMP || maxOf(between) > typical * KICK_GAP_SHARE) {
                    continue;
                }

                const hasKick = (thump) => thump >= typical * KICK_PRESENT_SHARE;
                const isSteady = (values) => values.filter(hasKick).length >= KICK_RETURN_BEATS - 1;

                if (isSteady(before) && isSteady(after) && hasKick(before[before.length - 1]) &&
                    after[0] >= getMedian(after)) {

                    returns.push(index);
                }
            }
        }

        return returns;
    };

    return { getKickReturns };
})();
