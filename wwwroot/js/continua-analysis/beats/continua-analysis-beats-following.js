/**
 * Follows the beats of a track that isn't at a steady tempo, as played by a live band, whose tempo
 * wanders a little about a constant one.
 *
 * Beaty bits are found 4 beats at a time, each step from the last, so where the music is unclear
 * they can wander off the tempo, or onto the off-beats and back, with a beat missed or added.  This
 * takes the same scores, but chooses all the beats together: those with the best scores in all,
 * less a cost for each beat's length being different from the tempo around it.
 */
Continua.AnalysisBeatsFollowing = (() => {

    "use strict";

    const { getDifferences, getMedian } = Continua.AnalysisNumbers;

    // The positions tried for each beat, to a slice.
    const STEPS = 4;

    // How much longer or shorter than the tempo around it a beat may be, and the cost of its being
    // so, times the square of the log of the ratio, against a typical beat's score of about 1.
    const MAX_CHANGE = 0.16;
    const CHANGE_COST = 300;

    // The beats each side that the tempo around a beat is taken from, and how much of its
    // difference from the track's is allowed for.
    const TEMPO_BEATS = 12;
    const TEMPO_SHARE = 0.8;

    // The beats each side that a score is measured against the loudest of, so that quiet parts
    // count too, but not less than this share of the track's.
    const LEVEL_BEATS = 8;
    const MIN_LEVEL = 0.15;

    // The share of a track's beats that must be in steady sections for it not to be followed: most
    // electronic music has nearly all of them, and a live band hardly any.
    const MIN_STEADY_SHARE = 0.5;

    // The followed beats go on beyond the beats first found RUN_BEATS at a time, for as long as
    // their scores are this many times what they are a quarter of a beat either side: not into an
    // intro without a clear beat, where it's about 2, as the best scores near the tempo are taken.
    const RUN_BEATS = 16;
    const CLEAR_BEAT_RATIO = 4;

    // The share of the beats first found that must be half way between the followed ones for those
    // to be moved half a beat, onto the same pulse: which of the two is the beat was judged then by
    // more than these scores, and most of the beats first found are usually on it.
    const MIN_OFF_BEAT_SHARE = 2 / 3;

    // The fewest beats a track may have.
    const MIN_BEATS = 64;

    /**
     * Gets scores divided by how high they get around each: the average of the highest in each beat
     * for LEVEL_BEATS each side.
     */
    const getLevelled = (scores, beatLength) => {

        const count = Math.ceil(scores.length / beatLength);
        const sums = new Float64Array(count + 1);

        for (let i = 0; i < count; i++) {

            const stop = Math.min(scores.length, Math.floor((i + 1) * beatLength));
            let highest = 0;

            for (let j = Math.floor(i * beatLength); j < stop; j++) {
                highest = Math.max(highest, scores[j]);
            }

            sums[i + 1] = sums[i] + highest;
        }

        const least = Math.max(1e-9, sums[count] / count * MIN_LEVEL);
        const levelled = new Float32Array(scores.length);

        for (let i = 0; i < scores.length; i++) {

            const beat = Math.min(count - 1, Math.floor(i / beatLength));
            const from = Math.max(0, beat - LEVEL_BEATS);
            const to = Math.min(count, beat + LEVEL_BEATS + 1);
            const level = Math.max(least, (sums[to] - sums[from]) / (to - from));

            levelled[i] = Math.min(1.5, Math.max(0, scores[i]) / level);
        }

        return levelled;
    };

    // Gets how good each position is for a beat, STEPS to a slice.
    const getScores = (a, beatLength) => {

        const mags = getLevelled(a.fft.magScores, beatLength);
        const vlfs = getLevelled(a.fft.vlfScores, beatLength);
        const scores = new Float32Array((a.trackLength - 1) * STEPS);

        for (let i = 0; i < scores.length; i++) {

            const slice = Math.floor(i / STEPS);
            const part = i / STEPS - slice;
            const at = (values) => values[slice] * (1 - part) + values[slice + 1] * part;

            scores[i] = 0.5 * at(mags) + 0.5 * at(vlfs);
        }

        return scores;
    };

    /**
     * Gets the beats with the best scores in all, given the tempo's beat length at each position
     * (all in steps).
     */
    const getBestBeats = (scores, beatLengthAt) => {

        const totals = new Float64Array(scores.length);
        const previous = new Int32Array(scores.length).fill(-1);
        const costs = new Map();

        // The costs of a beat's being each length, for a tempo's beat length.
        const getCosts = (beatLength) => {

            const key = Math.round(beatLength * 4);

            if (!costs.has(key)) {

                const from = Math.ceil(key / 4 * (1 - MAX_CHANGE));
                const to = Math.floor(key / 4 * (1 + MAX_CHANGE));
                const values = new Float64Array(to - from + 1);

                for (let length = from; length <= to; length++) {
                    values[length - from] = CHANGE_COST * Math.log(length * 4 / key) ** 2;
                }

                costs.set(key, { from, values });
            }

            return costs.get(key);
        };

        for (let pos = 0; pos < scores.length; pos++) {

            const { from, values } = getCosts(beatLengthAt(pos));
            let best = 0;
            let bestFrom = -1;

            for (let i = 0; i < values.length; i++) {

                const before = pos - from - i;

                if (before < 0) break;

                const total = totals[before] - values[i];

                if (total > best) {

                    best = total;
                    bestFrom = before;
                }
            }

            totals[pos] = scores[pos] + best;
            previous[pos] = bestFrom;
        }

        let last = 0;

        for (let pos = 0; pos < totals.length; pos++) {
            if (totals[pos] > totals[last]) last = pos;
        }

        const beats = [];

        for (let pos = last; pos >= 0; pos = previous[pos]) {
            beats.push(pos);
        }

        return beats.reverse();
    };

    /**
     * Gets a value indicating whether the beats keep to a steady tempo (or a few, one after
     * another), going by the beats themselves or the kicks near them.
     */
    const areSteady = (a, envelopes) => {

        const getSteadyShare = (positions) => {

            const count = Continua.AnalysisSteadySections.getSteadySections(positions)
                .reduce(
                    (sum, { points }) => sum + points[points.length - 1].x - points[0].x + 1,
                    0);

            return count / positions.length;
        };

        if (getSteadyShare(a.beats) >= MIN_STEADY_SHARE) return true;

        const fit = Continua.AnalysisKickChoosing.chooseKickFit(a, envelopes);

        return fit !== null && getSteadyShare(fit.fitted) >= MIN_STEADY_SHARE;
    };

    /**
     * Gets the beats (in steps) from about the first to the last of those first found, and on from
     * them for as long as there's a clear beat.
     */
    const getClearBeats = (beats, scores, foundBeats) => {

        const isClear = (from, to) => {

            let onBeats = 0;
            let between = 0;

            for (let i = Math.max(1, from); i < Math.min(beats.length - 1, to); i++) {

                const quarter = (beats[i + 1] - beats[i - 1]) / 8;

                onBeats += scores[beats[i]];
                between += (scores[Math.round(beats[i] - quarter)] +
                    scores[Math.round(beats[i] + quarter)]) / 2;
            }

            return onBeats > between * CLEAR_BEAT_RATIO;
        };

        const half = (beats[1] - beats[0]) / 2;
        const firstFound = foundBeats[0] * STEPS - half;
        const lastFound = foundBeats[foundBeats.length - 1] * STEPS + half;
        let from = Math.max(0, beats.findIndex(beat => beat >= firstFound));
        let to = beats.length;

        while (to > 0 && beats[to - 1] > lastFound) {
            to--;
        }

        while (from > 0 && isClear(from - RUN_BEATS, from)) {
            from = Math.max(0, from - RUN_BEATS);
        }

        while (to < beats.length && isClear(to, to + RUN_BEATS)) {
            to = Math.min(beats.length, to + RUN_BEATS);
        }

        return beats.slice(from, to);
    };

    // Gets the beats on the pulse that most of those first found are on (see MIN_OFF_BEAT_SHARE).
    const getOnFoundPulse = (beats, foundBeats) => {

        let index = 0;
        let count = 0;
        let offBeatCount = 0;

        for (const found of foundBeats) {

            while (index < beats.length - 2 && beats[index + 1] <= found) {
                index++;
            }

            const place = (found - beats[index]) / (beats[index + 1] - beats[index]);

            if (place < 0 || place > 1) continue;

            count++;
            if (place > 0.25 && place < 0.75) offBeatCount++;
        }

        return count && offBeatCount >= count * MIN_OFF_BEAT_SHARE
            ? beats.slice(0, -1).map((beat, i) => (beat + beats[i + 1]) / 2)
            : beats;
    };

    /**
     * Gets the track's beats (in slices), followed from its start to its end at about the tempo
     * found for it.
     */
    const getFollowedBeats = (a) => {

        const beatLength = a.roughBeatLength;
        const scores = getScores(a, beatLength);

        // At the track's tempo, and then at that around each beat.
        const first = getBestBeats(scores, () => beatLength * STEPS);
        const lengths = getDifferences(first);

        if (!lengths.length) return a.beats;

        const trackLength = getMedian(lengths);
        const around = lengths.map((_, i) => {

            const near = lengths.slice(Math.max(0, i - TEMPO_BEATS), i + TEMPO_BEATS + 1);
            const mean = near.reduce((sum, length) => sum + length, 0) / near.length;

            return trackLength + (mean - trackLength) * TEMPO_SHARE;
        });

        let index = 0;

        const beats = getBestBeats(scores, (pos) => {

            while (index < around.length - 1 && first[index + 1] <= pos) {
                index++;
            }

            return around[index];
        });

        return getOnFoundPulse(
            getClearBeats(beats, scores, a.beats).map(beat => beat / STEPS),
            a.beats);
    };

    /**
     * Follows the track's beats, if they aren't at a steady tempo.
     */
    const followBeats = (a, envelopes) => {

        if (areSteady(a, envelopes)) return;

        const beats = getFollowedBeats(a);

        if (beats.length < MIN_BEATS) return;

        a.beats = beats;
        a.isFollowed = true;
        a.beatyBits = Continua.AnalysisBeatyBits.beatyBitsFromBeats(a);
        Continua.AnalysisBeatsFilling.generateExtendedBeats(a);

        a.warnings.push("The tempo isn't steady, so the beats were followed");
    };

    return { followBeats };
})();
