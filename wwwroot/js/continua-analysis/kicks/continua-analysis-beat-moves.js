/**
 * Finds where a track's beat moves by half a beat, part of the way through, though its tempo stays
 * the same: as where it was edited, and the drums come back after a breakdown half a beat sooner or
 * later than they would have.  The beats found are then on the kicks on one side of it, but on the
 * off-beats on the other.
 */
Continua.AnalysisBeatMoves = (() => {

    "use strict";

    const { SAMPLE_RATE, SLICE_LENGTH } = Continua.AnalysisConstants;
    const { maxOf } = Continua.AnalysisNumbers;

    // The fewest beats of a steady section to go by its tempo throughout the track.
    const MIN_STEADY_BEATS = 128;

    // How many beats the kicks are compared over at a time, on the beats and half a beat from them,
    // and how far (in milliseconds) from there they may be, in steps.
    const WINDOW = 8;
    const REACH_MS = 36;
    const STEP_MS = 12;

    // The most that one window's difference in thump (see getThump) counts, so that a few loud ones
    // don't outweigh the rest.
    const MAX_DIFFERENCE = 4;

    // A window has clear kicks with this much of a thump, this many times what there is half a beat
    // away, and attacks this many times as sharp.
    const CLEAR_THUMP = 2.5;
    const THUMP_MARGIN = 3;
    const SHARPNESS_MARGIN = 1.2;

    // On each side of the move, the fewest beats, the fewest windows with clear kicks, and the
    // share of the windows that must have more of a thump there than half a beat away.  None may
    // have clear kicks half a beat away, as they do after a breakdown whose off-beat bass line
    // otherwise looks much the same.
    const MIN_SIDE_BEATS = 48;
    const MIN_CLEAR_WINDOWS = 3;
    const MIN_THUMP_SHARE = 0.85;

    // How much of a window's thump, against its side's, puts it among those with the kicks, rather
    // than in the breakdown between them.
    const KICKS_SHARE = 0.6;

    const getMean = (values) =>
        values.reduce((sum, value) => sum + value, 0) / (values.length || 1);

    // The most thump, and the sharpest attacks, there are around some positions.
    const measure = (envelopes, positions) => {

        const result = { thump: -Infinity, sharpness: 0 };

        for (let ms = -REACH_MS; ms <= REACH_MS; ms += STEP_MS) {

            const shift = ms / 1000 * SAMPLE_RATE / SLICE_LENGTH;
            const shifted = positions.map(position => position + shift);

            result.thump = Math.max(
                result.thump,
                Continua.AnalysisKickMeasures.getThump(envelopes, shifted));
            result.sharpness = Math.max(
                result.sharpness,
                Continua.AnalysisKickMeasures.getAttackSharpness(envelopes, shifted, STEP_MS / 2));
        }

        return result;
    };

    /**
     * Gets the window that best divides those with their kicks on the beats from those with them
     * half a beat away, and which come first; or null if they're not better divided than not.
     */
    const getDivision = (windows) => {

        const differences = windows.map(({ onBeat, offBeat }) => Math.max(
            -MAX_DIFFERENCE,
            Math.min(MAX_DIFFERENCE, onBeat.thump - offBeat.thump)));
        const total = differences.reduce((sum, value) => sum + value, 0);
        let best = { score: Math.abs(total), index: null };
        let before = 0;

        differences.forEach((difference, i) => {

            const score = Math.abs(before - (total - before));

            if (score > best.score) best = { score, index: i, isOnBeatFirst: before > 0 };

            before += difference;
        });

        return best.index === null ? null : best;
    };

    const hasClearKicks = (own, other) => own.thump >= CLEAR_THUMP &&
        own.thump >= other.thump * THUMP_MARGIN &&
        own.sharpness >= other.sharpness * SHARPNESS_MARGIN;

    // Gets a value indicating whether one side's kicks are clearly where they're said to be.
    const isClear = (windows, own, other) =>
        windows.length * WINDOW >= MIN_SIDE_BEATS &&
        windows.filter(item => hasClearKicks(item[own], item[other])).length >=
            MIN_CLEAR_WINDOWS &&
        !windows.some(item => hasClearKicks(item[other], item[own])) &&
        windows.filter(item => item[own].thump > item[other].thump).length >=
            windows.length * MIN_THUMP_SHARE;

    /**
     * Gets the beats with the move allowed for, or null if there's none.  All of them are put at
     * the steady tempo, half a beat apart on its two sides, as those on the off-beats have only
     * other sounds to follow; those between the kicks either side are evenly spaced.
     */
    const getMovedBeats = (beats, envelopes) => {

        const sections = Continua.AnalysisSteadySections.getSteadySections(beats);
        const length = maxOf(sections.map(section => section.points.length));

        if (length < MIN_STEADY_BEATS) return null;

        const { line } = sections.find(section => section.points.length === length);
        const beatLength = line.at(1) - line.at(0);

        // The tempo must be the same throughout, or the line isn't where the beats are.
        const isNear = beats.every((beat, i) => Math.abs(beat - line.at(i)) < beatLength / 4);

        if (!isNear) return null;

        const windows = [];

        for (let from = 0; from + WINDOW <= beats.length; from += WINDOW) {

            const positions = Array.from({ length: WINDOW }, (_, i) => line.at(from + i));

            windows.push({
                from,
                onBeat: measure(envelopes, positions),
                offBeat: measure(envelopes, positions.map(position => position + beatLength / 2))
            });
        }

        const division = getDivision(windows);

        if (!division) return null;

        const [first, second] = division.isOnBeatFirst
            ? ["onBeat", "offBeat"]
            : ["offBeat", "onBeat"];

        // Each side without the breakdown between them.
        const withKicks = (side, own) => {

            const least = getMean(side.map(item => item[own].thump)) * KICKS_SHARE;

            return side.map((item, i) => item[own].thump >= least ? i : -1)
                .filter(i => i !== -1);
        };

        const before = windows.slice(0, division.index);
        const after = windows.slice(division.index);
        const last = withKicks(before, first).pop();
        const next = withKicks(after, second)[0];

        if (last === undefined || next === undefined) return null;

        const early = before.slice(0, last + 1);
        const late = after.slice(next);

        if (!isClear(early, first, second) || !isClear(late, second, first)) return null;

        const half = (side) => side === "offBeat" ? beatLength / 2 : 0;
        const lastIndex = early[early.length - 1].from + WINDOW - 1;
        const nextIndex = late[0].from;
        const start = line.at(lastIndex) + half(first);
        const stop = line.at(nextIndex) + half(second);

        // So many beats and a half apart, made a whole number, and a little faster.
        const count = Math.ceil((stop - start) / beatLength - 0.25);
        const moved = [];

        for (let i = 0; i < lastIndex; i++) {
            moved.push(line.at(i) + half(first));
        }

        for (let i = 0; i < count; i++) {
            moved.push(start + (stop - start) * i / count);
        }

        for (let i = nextIndex; i < beats.length; i++) {
            moved.push(line.at(i) + half(second));
        }

        return moved;
    };

    /**
     * Puts the beats on the kicks on both sides of where the beat moves by half a beat, if it does.
     */
    const followMove = (a, envelopes) => {

        if (a.isFollowed) return;

        const beats = getMovedBeats(
            Continua.AnalysisBeatsOnKicks.getBeatsOnKicks(a, envelopes),
            envelopes);

        if (!beats) return;

        // The last may now be beyond the end of the track.
        a.beats = beats.filter(beat => beat < a.trackLength);

        // Closer to their kicks, which may be out of reach in one go when the beats are put on them
        // at the end.
        Continua.AnalysisBeatsOnKicks.nudgeBeatsOntoKicks(a, envelopes);
        a.warnings.push("The beat moves by half a beat part of the way through");
    };

    return { getMovedBeats, followMove };
})();
