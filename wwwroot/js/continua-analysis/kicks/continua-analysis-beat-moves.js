/**
 * Finds where a track's beat moves by half a beat, part of the way through, though its tempo stays
 * the same on both sides: as where it was edited, or gains half a beat in a quiet passage.  The
 * beats found are then on the kicks on one side of it, but on the off-beats on the other.
 */
Continua.AnalysisBeatMoves = (() => {

    "use strict";

    const { SAMPLE_RATE, SLICE_LENGTH } = Continua.AnalysisConstants;
    const { getMedian, maxOf } = Continua.AnalysisNumbers;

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
    const KICKS_SHARE = 0.5;

    // How much more the backbeat must be on one side's beats than on the other's, over all the
    // windows on its side of the move, for the move to be put there; and in a window, for it to be
    // where the beat has settled again.
    const MIN_BACKBEAT = 2;
    const MIN_WINDOW_BACKBEAT = 0.5;

    // How many beats at a time are checked for the music sliding off the steady tempo, as it moves,
    // and by how much of a beat it must.
    const SLIDE_BEATS = 4;
    const MIN_SLIDE = 0.035;

    // How many beats at a time are checked for how far the music is from the steady tempo, as it
    // may wander from it a little on either side of the move.
    const WANDER_BEATS = 16;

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

    // Gets the indexes of one side's windows without those in the breakdown beside it.
    const getWithKicks = (side, own) => {

        const least = getMean(side.map(item => item[own].thump)) * KICKS_SHARE;

        return side.map((item, i) => item[own].thump >= least ? i : -1).filter(i => i !== -1);
    };

    /**
     * Gets the last window before the move, and the first after it.  Between the kicks either side
     * there may be a long passage with a bass line that's no guide to where its beats are, but its
     * snares are, being on every other beat.
     */
    const getMovePlace = (windows, line, { first, second }, { last, next }, attacks) => {

        const half = (line.at(1) - line.at(0)) / 2;

        // The first side's kicks are certain up to here.
        const from = 1 + windows.slice(0, last + 1)
            .map(item => hasClearKicks(item[first], item[second]))
            .lastIndexOf(true);

        // How much more of a backbeat each window between has on the second side's beats.
        const differences = windows.slice(from, next).map((item) => {

            const [onBeat, offBeat] = [0, half].map(shift =>
                Continua.AnalysisBackbeats.getBackbeat(
                    attacks,
                    Array.from({ length: WINDOW }, (_, i) => line.at(item.from + i) + shift)));

            return second === "onBeat" ? onBeat - offBeat : offBeat - onBeat;
        });

        // Where those before it have the most on the first side's, and those after it the second's.
        let after = differences.reduce((sum, value) => sum + value, 0);
        let before = 0;
        let best = null;

        differences.forEach((difference, i) => {

            if (after >= MIN_BACKBEAT && (!best || after - before > best.score)) {
                best = { score: after - before, index: i };
            }

            before += difference;
            after -= difference;
        });

        if (!best) return { last, next };

        const settled = differences.findIndex((difference, i) =>
            i >= best.index && difference >= MIN_WINDOW_BACKBEAT);

        if (settled === -1) return { last, next };

        return {
            last: getWithKicks(windows.slice(0, from + best.index), first).pop(),
            next: from + settled
        };
    };

    /**
     * Gets how far the music stays at the steady tempo from a beat, in a direction (1 for later, -1
     * for earlier), and no further than a limit.
     */
    const getSteadyLimit = (attacks, line, beat, direction, limit) => {

        const getOffset = (i) => Continua.AnalysisBackbeats.getOffset(
            attacks,
            line,
            Math.min(i, i + direction * SLIDE_BEATS),
            Math.max(i, i + direction * SLIDE_BEATS));

        // Where the attacks are on the steady side, as they're all measured a little late.
        const offsets = [1, 2, 3, 4]
            .map(i => getOffset(beat - direction * i * SLIDE_BEATS))
            .filter(offset => offset !== null);

        if (!offsets.length) return beat;

        const usual = getMedian(offsets);

        let last = beat;

        while ((limit - last) * direction > SLIDE_BEATS) {

            const offset = getOffset(last);

            if (offset === null || Math.abs(offset - usual) > MIN_SLIDE) break;

            last += direction * SLIDE_BEATS;
        }

        return last;
    };

    /**
     * Gets a function that gets how far (in beats) the music is from the steady tempo at a beat,
     * from one to another, changing evenly between the places it's measured at.
     */
    const getWanderer = (attacks, line, fromBeat, toBeat) => {

        const points = [];

        for (let i = fromBeat; i + WANDER_BEATS <= toBeat; i += WANDER_BEATS) {

            const y = Continua.AnalysisBackbeats.getOffset(attacks, line, i, i + WANDER_BEATS);

            if (y !== null) points.push({ x: i + WANDER_BEATS / 2, y });
        }

        if (!points.length) return () => 0;

        // Without any that's out on its own.
        const smooth = points.map(({ x }, i) => ({
            x,
            y: getMedian(points.slice(Math.max(0, i - 1), i + 2).map(point => point.y))
        }));

        return (beat) => {

            const next = smooth.findIndex(point => point.x > beat);

            if (next === -1) return smooth[smooth.length - 1].y;
            if (next === 0) return smooth[0].y;

            const before = smooth[next - 1];
            const after = smooth[next];

            return before.y + (after.y - before.y) * (beat - before.x) / (after.x - before.x);
        };
    };

    // Gets how far the kicks are from some positions, on the whole.
    const getKickOffset = (envelopes, positions) => getMedian(positions
        .map(position => {

            const onset = Continua.AnalysisKickOnsets.findKickOnset(envelopes, position);

            return onset && (onset.attack ?? onset.position) - position;
        })
        .filter(offset => offset !== null));

    /**
     * Gets the beats with the move allowed for, or null if there's none.  Those on its two sides
     * are put near the steady tempo, half a beat apart, as those on the off-beats had only other
     * sounds to follow; those between are evenly spaced.
     */
    const getMovedBeats = (beats, envelopes, left, right) => {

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

        const before = windows.slice(0, division.index);
        const after = windows.slice(division.index);
        const last = getWithKicks(before, first).pop();
        const next = getWithKicks(after, second)[0];

        if (last === undefined || next === undefined) return null;

        const early = before.slice(0, last + 1);
        const late = after.slice(next);

        if (!isClear(early, first, second) || !isClear(late, second, first)) return null;

        const attacks = Continua.AnalysisBackbeats.getSnareAttacks(left, right);
        const place = getMovePlace(
            windows,
            line,
            { first, second },
            { last, next: division.index + next },
            attacks);
        const lastWindowStop = windows[place.last].from + WINDOW;
        const nextWindowStart = windows[place.next].from;

        // More closely than by the window, by where the music leaves the steady tempo.
        const lastIndex = getSteadyLimit(attacks, line, lastWindowStop, 1, nextWindowStart) - 1;
        const nextIndex = getSteadyLimit(attacks, line, nextWindowStart, -1, lastIndex + 1);

        // Where each side's beats are: with the music, and then on its clearest kicks.
        const getSideBeats = (side, own, other, fromBeat, toBeat) => {

            const half = own === "offBeat" ? beatLength / 2 : 0;
            const getWander = getWanderer(attacks, line, fromBeat, toBeat);
            const getBeat = (i) => line.at(i) + half + getWander(i) * beatLength;
            const offset = getKickOffset(
                envelopes,
                side.filter(item => hasClearKicks(item[own], item[other]))
                    .flatMap(({ from }) =>
                        Array.from({ length: WINDOW }, (_, i) => getBeat(from + i))));

            return Array.from(
                { length: toBeat - fromBeat },
                (_, i) => getBeat(fromBeat + i) + offset);
        };

        const firstBeats = getSideBeats(early, first, second, 0, lastIndex + 1);
        const secondBeats = getSideBeats(late, second, first, nextIndex, beats.length);
        const start = firstBeats[lastIndex];
        const stop = secondBeats[0];

        // So many beats and a half apart, made a whole number, and a little faster.
        const count = Math.ceil((stop - start) / beatLength - 0.25);
        const between = Array.from(
            { length: count - 1 },
            (_, i) => start + (stop - start) * (i + 1) / count);

        return firstBeats.concat(between, secondBeats);
    };

    /**
     * Puts the beats on the kicks on both sides of where the beat moves by half a beat, if it does.
     */
    const followMove = (a, left, right, envelopes) => {

        if (a.isFollowed) return;

        const beats = getMovedBeats(
            Continua.AnalysisBeatsOnKicks.getBeatsOnKicks(a, envelopes),
            envelopes,
            left,
            right);

        if (!beats) return;

        // The last may now be beyond the end of the track.
        a.beats = beats.filter(beat => beat < a.trackLength);

        a.beatyBits = Continua.AnalysisBeatyBits.beatyBitsFromBeats(a);
        Continua.AnalysisBeatsFilling.generateExtendedBeats(a);

        // They're on their kicks already, and putting them there again would spread the move out.
        a.isMoved = true;
        a.warnings.push("The beat moves by half a beat part of the way through");
    };

    return { getMovedBeats, followMove };
})();
