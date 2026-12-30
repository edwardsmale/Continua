/**
 * Chooses how far to move all the beats to look for the kicks, where they may have been found early
 * or late throughout.
 */
Continua.AnalysisKickChoosing = (() => {

    "use strict";

    const { getMedian, toSeconds } = Continua.AnalysisNumbers;
    const { SAMPLE_RATE, SLICE_LENGTH } = Continua.AnalysisConstants;

    // How far either side of the beats (in milliseconds) the kicks are also looked for, as the
    // beats may be early or late throughout by more than the close search reaches: short of a
    // sixteenth note, as a bass line's notes there are often more regular than the kicks.  How many
    // of the commonest distances there are tried.  And when one is taken: only if kicks are found
    // where the beats are for fewer than KICK_NEAR_SHARE of them, and at the distance for many
    // times as many beats (KICK_SHIFT_MARGIN), and for KICK_SHIFT_SHARE of them at least.
    const KICK_WIDE_SEARCH_MS = 75;
    const KICK_SHIFT_CANDIDATES = 4;
    const KICK_NEAR_SHARE = 0.5;
    const KICK_SHIFT_MARGIN = 1.5;
    const KICK_SHIFT_SHARE = 0.25;

    // How sharp the attacks must be at the distance for it to be taken, against those where the
    // beats are: a bass line's notes may be more regular than the kicks, but they start more
    // softly.
    const KICK_SHIFT_SHARPNESS = 0.95;

    // And how much of a thump (see getThump) there must be at the distance, against that where the
    // beats are: with much less, what's there is something after the kick, such as a clap.
    const KICK_SHIFT_THUMP = 0.5;

    // And how one distance is chosen over another: the one with kicks for more beats, unless the
    // other has nearly as many (KICK_SHARPER_COUNT times) and its attacks are clearly sharper
    // (KICK_SHARPER times), with at least as much of a thump, as a bass line's rises may be a
    // little more regular than the kicks (and a clap or hat just after them sharper).
    const KICK_SHARPER_COUNT = 0.8;
    const KICK_SHARPER = 1.15;

    /**
     * Gets how far (in slices) the kicks may be from the beats on the whole, beyond the close
     * search's reach, for beats early or late throughout: the distances, within
     * KICK_WIDE_SEARCH_MS, of the most of the low band's clear rises, give or take 3 milliseconds,
     * the commonest first.  Every clear rise counts, not just the steepest, as a bass note between
     * the kicks may rise more steeply than they do.
     */
    const getKickShifts = (envelopes, beats) => {

        const envelope = envelopes.low;
        const rises = [];

        for (const beat of beats) {

            const centre = Math.round(toSeconds(beat) * 1000);
            const riseAt = (ms) => ms >= 2 && ms + 2 < envelope.length
                ? envelope[ms + 2] - envelope[ms - 2]
                : -Infinity;

            for (let ms = centre - KICK_WIDE_SEARCH_MS; ms <= centre + KICK_WIDE_SEARCH_MS; ms++) {

                const rise = riseAt(ms);

                if (rise < Continua.AnalysisKickOnsets.KICK_RISE) continue;

                // Only the steepest point of each rise, within 5 milliseconds.
                let isPeak = true;

                for (let d = 1; d <= 5 && isPeak; d++) {
                    if (riseAt(ms - d) > rise || riseAt(ms + d) >= rise) isPeak = false;
                }

                if (!isPeak) continue;

                let level = -Infinity;

                for (let after = ms; after < Math.min(envelope.length, ms + 15); after++) {
                    level = Math.max(level, envelope[after]);
                }

                rises.push({ offset: ms - centre, level });
            }
        }

        if (!rises.length) return [];

        // Only those about as loud as the track's typical kick, counted by the millisecond.
        const quietest = getMedian(rises.map(rise => rise.level)) -
            Continua.AnalysisKickFitting.KICK_LEVEL_RANGE;
        const counts = new Array(2 * KICK_WIDE_SEARCH_MS + 1).fill(0);
        let total = 0;

        for (const rise of rises) {

            if (rise.level < quietest) continue;

            counts[rise.offset + KICK_WIDE_SEARCH_MS]++;
            total++;
        }

        const countAround = (offset) => {

            let count = 0;

            for (let d = -3; d <= 3; d++) {
                count += counts[offset + d + KICK_WIDE_SEARCH_MS] || 0;
            }

            return count;
        };

        const shifts = [];
        const ranked = [];

        for (let offset = -KICK_WIDE_SEARCH_MS; offset <= KICK_WIDE_SEARCH_MS; offset++) {

            if (Math.abs(offset) >= Continua.AnalysisKickOnsets.KICK_SEARCH_MS - 5) {
                ranked.push({ offset, count: countAround(offset) });
            }
        }

        ranked.sort((x, y) => y.count - x.count);

        for (const item of ranked) {

            if (shifts.length >= KICK_SHIFT_CANDIDATES || !item.count) break;

            if (shifts.every(offset => Math.abs(offset - item.offset) > 6)) {
                shifts.push(item.offset);
            }
        }

        return shifts.map(offset => offset / 1000 * SAMPLE_RATE / SLICE_LENGTH);
    };

    /**
     * Gets a value indicating whether a fit of the beats to kicks is better than another (see
     * KICK_SHARPER).
     */
    const isBetterKickFit = (fit, other) => {

        const isClearlySharper = (x, y) => x.count >= y.count * KICK_SHARPER_COUNT &&
            x.sharpness >= y.sharpness * KICK_SHARPER && x.thump >= y.thump;

        if (isClearlySharper(fit, other)) return true;
        if (isClearlySharper(other, fit)) return false;

        return fit.count > other.count;
    };

    /**
     * Gets the beats' kicks (see fitKicks), and how far off they were looked for, or null if there
     * are none.
     */
    const chooseKickFit = (a, envelopes) => {

        // The kicks where the beats are, or, if few are found there, a little further off where
        // many more are.
        const near = Continua.AnalysisKickFitting.fitKicks(a, envelopes, 0);
        const nearCount = near?.count || 0;
        let best = near && { ...near, shift: 0 };

        if (nearCount < a.beats.length * KICK_NEAR_SHARE) {

            for (const shift of getKickShifts(envelopes, a.beats)) {

                const fit = Continua.AnalysisKickFitting.fitKicks(a, envelopes, shift);
                const isEnough = fit && fit.count >= nearCount * KICK_SHIFT_MARGIN &&
                    fit.count >= a.beats.length * KICK_SHIFT_SHARE &&
                    fit.sharpness >= (near?.sharpness || 0) * KICK_SHIFT_SHARPNESS &&
                    (!near || fit.thump >= near.thump * (near.thump > 0 ? KICK_SHIFT_THUMP : 1));

                if (isEnough && (!best || isBetterKickFit(fit, best))) best = { ...fit, shift };
            }
        }

        return best;
    };

    return { KICK_WIDE_SEARCH_MS, chooseKickFit };
})();
