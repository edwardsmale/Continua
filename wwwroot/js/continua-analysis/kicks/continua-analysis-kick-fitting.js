/**
 * Fits the beats to the kicks near them, each by a steady line through those of the beats around
 * it.
 */
Continua.AnalysisKickFitting = (() => {

    "use strict";

    const { getMedian } = Continua.AnalysisNumbers;

    // How much quieter (as a log of energy) than the track's typical kick a kick may be: 10 times
    // (as the relative rise alone finds them in the faint low end of quiet passages).
    const KICK_LEVEL_RANGE = Math.log(10);

    // How many beats either side of a beat its position is fitted to, and the fewest of them that
    // must have kicks for the fit to be used.
    const KICK_FIT_BEATS = 8;
    const MIN_KICKS = 6;

    // How far (in slices: about 8 ms) an onset may be from the line through those of the beats
    // around it to count towards it, and the share of them that must be that close for the line to
    // be used: with more scattered than that, they're not one beat's kicks, such as off-beat bass
    // notes or claps where the beats aren't on the kicks.
    const MAX_KICK_SCATTER = 0.69;
    const MIN_CLOSE_SHARE = 0.7;

    // The fewest kicks' attacks that must be found to move the onsets to them, and how far apart
    // (in slices: about 12 ms, between the quartiles) they may be.
    const MIN_ATTACKS = 16;
    const MAX_ATTACK_SPREAD = 1.03;

    /**
     * Moves the beats onto their kicks' onsets, to the millisecond rather than BeatMap's slice:
     * each to where a line through the onsets of the beats around it puts it, so that it keeps to
     * the tempo, and one beat's onset found a little out doesn't move it.  Where too few of those
     * beats have kicks, as in a breakdown, the beats are spaced evenly between the kicks either
     * side (or carried on from the kicks on one side, at their beat length), as the tempo carries
     * on through; and where there are no kicks at all, moved as far as the beats are on the whole.
     */
    /**
     * Gets how far before the low band's onsets (in slices, as a negative number) the kicks'
     * attacks are on the whole: the median of those found, if there are enough and they agree
     * (as they do for a kick, the same sound every beat, but not for bass notes or pads); and
     * otherwise 0.
     */
    const getAttackLead = (onsets) => {

        const leads = onsets.filter(onset => onset !== null && onset.attack !== null)
            .map(onset => onset.attack - onset.position)
            .sort((x, y) => x - y);

        if (leads.length < MIN_ATTACKS ||
            leads.length < onsets.filter(onset => onset !== null).length / 2) {

            return 0;
        }

        const quartile = (q) => leads[Math.floor((leads.length - 1) * q)];
        const spread = quartile(0.75) - quartile(0.25);

        return spread <= MAX_ATTACK_SPREAD ? getMedian(leads) : 0;
    };

    /**
     * Gets the value at x = 0 of the line most of the points (onsets by beat) are close to, or null
     * if there are too few, or they're not mostly close to one.  Those far from it (another sound,
     * not the kick) are left out, rather than have even one of them pull the line off the rest.
     */
    const getSteadyValue = (points) => {

        if (points.length < MIN_KICKS) return null;

        // The line through the medians, which up to a quarter or so of strays don't move.
        const slopes = [];

        for (let i = 0; i < points.length; i++) {

            for (let j = i + 1; j < points.length; j++) {
                slopes.push((points[j].y - points[i].y) / (points[j].x - points[i].x));
            }
        }

        const roughSlope = getMedian(slopes);
        const roughValue = getMedian(points.map(point => point.y - roughSlope * point.x));
        const close = points.filter(point =>
            Math.abs(point.y - roughValue - roughSlope * point.x) <= MAX_KICK_SCATTER);

        if (close.length < MIN_KICKS || close.length < points.length * MIN_CLOSE_SHARE) return null;

        // The best line through those close to it.
        const meanX = close.reduce((sum, point) => sum + point.x, 0) / close.length;
        const meanY = close.reduce((sum, point) => sum + point.y, 0) / close.length;
        const spreadX = close.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);
        const slope = close.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0) /
            spreadX;

        return meanY - slope * meanX;
    };

    /**
     * Gets the beats' kicks, looked for closely around where the beats are moved by shift (in
     * slices), and where each beat would be on the line through those around it, if they keep close
     * to it (or null); with how many beats that is, how far the kicks are from them on the whole,
     * and how sharp the attacks are there; or null if there are none.
     */
    const fitKicks = (a, envelopes, shift) => {

        const found = a.beats.map(beat =>
            Continua.AnalysisKickOnsets.findKickOnset(envelopes, beat + shift));
        const levels = found.filter(onset => onset !== null).map(onset => onset.level);

        if (!levels.length) return null;

        // Only those about as loud as the track's typical kick.
        const quietest = getMedian(levels) - KICK_LEVEL_RANGE;
        const loud = found.map(onset => onset !== null && onset.level >= quietest ? onset : null);
        const lead = getAttackLead(loud);

        // Each kick's own attack where the attacks agree, as how far they are before the low band's
        // onsets may differ between parts of the track, such as those with and without a bass line.
        const onsets = loud.map(onset => onset === null
            ? null
            : (lead && onset.attack) || onset.position + lead);
        const differences = a.beats.map((beat, i) => onsets[i] === null ? null : onsets[i] - beat)
            .filter(difference => difference !== null);

        if (!differences.length) return null;

        const typicalOffset = getMedian(differences);

        const fitted = a.beats.map((beat, i) => {

            const points = [];

            for (let j = Math.max(0, i - KICK_FIT_BEATS);
                j <= Math.min(a.beats.length - 1, i + KICK_FIT_BEATS); j++) {

                if (onsets[j] !== null) points.push({ x: j - i, y: onsets[j] });
            }

            return getSteadyValue(points);
        });

        const positions = fitted.map((position, i) => position ?? a.beats[i] + typicalOffset);

        return {
            onsets,
            fitted,
            typicalOffset,
            count: fitted.filter(position => position !== null).length,
            sharpness: Continua.AnalysisKickMeasures.getAttackSharpness(envelopes, positions),
            thump: Continua.AnalysisKickMeasures.getThump(envelopes, positions)
        };
    };

    /**
     * Gets the beats with those not fitted to kicks (null in fitted) spaced evenly between the
     * fitted ones either side; before the first fitted one or after the last, moved as far as their
     * onsets are from them on the whole (or else as the nearest fitted one was), keeping their own
     * spacing, as carrying a beat length on for many beats would drift; or, with none fitted,
     * moved by the typical offset.
     */
    const fillUnfittedBeats = (beats, fitted, onsets, typicalOffset) => {

        const known = [];

        fitted.forEach((position, i) => { if (position !== null) known.push(i); });

        if (!known.length) return beats.map(beat => beat + typicalOffset);

        // How far a run of beats' onsets are from them on the whole, or null with too few onsets.
        const runOffset = (from, to) => {

            const differences = [];

            for (let i = from; i <= to; i++) {
                if (onsets[i] !== null) differences.push(onsets[i] - beats[i]);
            }

            return differences.length >= MIN_KICKS ? getMedian(differences) : null;
        };

        const first = known[0];
        const last = known[known.length - 1];
        const leadingOffset = runOffset(0, first - 1) ?? fitted[first] - beats[first];
        const trailingOffset = runOffset(last + 1, beats.length - 1) ?? fitted[last] - beats[last];

        const result = fitted.slice();

        for (let i = 0; i < beats.length; i++) {

            if (result[i] !== null) continue;

            // The fitted beats either side: the last before and the first after.
            const after = known.findIndex(index => index > i);
            const before = after === -1 ? known.length - 1 : after - 1;

            if (after !== -1 && before >= 0) {

                const i0 = known[before];
                const i1 = known[after];

                result[i] = fitted[i0] + (fitted[i1] - fitted[i0]) * (i - i0) / (i1 - i0);
            }
            else {
                result[i] = beats[i] + (after === -1 ? trailingOffset : leadingOffset);
            }
        }

        return result;
    };

    return {
        KICK_LEVEL_RANGE,
        MIN_CLOSE_SHARE,
        fitKicks,
        fillUnfittedBeats
    };
})();
