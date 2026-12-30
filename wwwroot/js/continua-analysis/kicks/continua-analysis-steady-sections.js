/**
 * The sections of a track at a steady tempo, whose beats are put on a straight line.
 */
Continua.AnalysisSteadySections = (() => {

    "use strict";

    const { getMedian } = Continua.AnalysisNumbers;

    // The tempo is taken to be the same throughout a part of a track (see getSteadySections) with
    // at least STEADY_SECTION_BEATS beats fitted to kicks, when STEADY_CLOSE_SHARE of them are
    // within STEADY_TOLERANCE (in slices: about 6 ms) of one line.  It's extended STEADY_STEP_BEATS
    // at a time, and to the track's start or end over beats without kicks only if, as first found,
    // they're within STEADY_BEATS_TOLERANCE (about 60 ms) of the line.
    const STEADY_SECTION_BEATS = 32;
    const STEADY_STEP_BEATS = 8;
    const STEADY_CLOSE_SHARE = 0.95;
    const STEADY_TOLERANCE = 0.52;
    const STEADY_BEATS_TOLERANCE = 5.2;

    /**
     * Gets the line through points (positions by beat index), leaving out those not within
     * STEADY_TOLERANCE of it, or null if too few are (STEADY_CLOSE_SHARE).
     */
    const getSteadyLine = (points) => {

        // Roughly, from points half of them apart, then from those close to that line.
        const half = points.length >> 1;
        let slope = getMedian(points.slice(half)
            .map((point, i) => (point.y - points[i].y) / (point.x - points[i].x)));
        let value = getMedian(points.map(point => point.y - slope * point.x));

        for (let round = 0; round < 3; round++) {

            const close = points.filter(point => Math.abs(point.y - value - slope * point.x) <=
                STEADY_TOLERANCE);

            if (close.length < points.length * STEADY_CLOSE_SHARE) return null;

            const meanX = close.reduce((sum, point) => sum + point.x, 0) / close.length;
            const meanY = close.reduce((sum, point) => sum + point.y, 0) / close.length;
            const spreadX = close.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);

            slope = close.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0) /
                spreadX;
            value = meanY - slope * meanX;
        }

        return { at: (x) => value + slope * x };
    };

    /**
     * Gets two parts' points as one steady section, with the line through them all, or null if one
     * line doesn't do for both.
     */
    const joinSections = (points, laterPoints) => {

        const joined = points.concat(laterPoints);
        const line = getSteadyLine(joined);
        const isOnLine = (part) =>
            part.filter(point => Math.abs(point.y - line.at(point.x)) <= STEADY_TOLERANCE).length >=
                part.length * STEADY_CLOSE_SHARE;

        return line && isOnLine(points) && isOnLine(laterPoints) ? { points: joined, line } : null;
    };

    /**
     * Gets the parts of a track throughout each of which the tempo is the same (whatever it is), as
     * their points (the beats fitted to kicks) and the line through them.  A track may have one, as
     * most electronic music does; several, where its tempo changes; or none, where it's never
     * steady.
     */
    const getSteadySections = (fitted) => {

        const points = [];

        fitted.forEach((position, i) => {
            if (position !== null) points.push({ x: i, y: position });
        });

        const isClose = (line, point) => Math.abs(point.y - line.at(point.x)) <= STEADY_TOLERANCE;
        const sections = [];
        let start = 0;

        while (start + STEADY_SECTION_BEATS <= points.length) {

            let stop = start + STEADY_SECTION_BEATS;
            let line = getSteadyLine(points.slice(start, stop));

            if (!line) {

                start += STEADY_STEP_BEATS;
                continue;
            }

            // On for as long as the next beats are mostly on the line.
            while (stop < points.length) {

                const next = points.slice(stop, stop + STEADY_STEP_BEATS);

                if (next.filter(point => isClose(line, point)).length <
                    next.length * Continua.AnalysisKickFitting.MIN_CLOSE_SHARE) {

                    break;
                }

                const longer = getSteadyLine(points.slice(start, stop + next.length));

                if (!longer) break;

                line = longer;
                stop += next.length;
            }

            // Without any at its ends that are well off its line, as where the tempo has just
            // changed.
            const isFar = (point) => Math.abs(point.y - line.at(point.x)) > 2 * STEADY_TOLERANCE;
            let first = start;
            let end = stop;

            while (isFar(points[first])) {
                first++;
            }

            while (isFar(points[end - 1])) {
                end--;
            }

            const own = points.slice(first, end);

            // Part of the section before, if one line does for both: the kicks then carry on just
            // where they would have, so the tempo was the same between them, whatever the beats
            // first found there.
            const last = sections[sections.length - 1];
            const joined = last && joinSections(last.points, own);

            if (joined) {
                sections[sections.length - 1] = joined;
            }
            else {
                sections.push({ points: own, line });
            }

            start = stop;
        }

        return sections;
    };

    // Gets a value indicating whether the beats from one index to another, as first found, are all
    // roughly where a line has them: if not, the tempo's different there.
    const areBeatsNear = (line, beats, from, to) => {

        for (let i = from; i <= to; i++) {
            if (Math.abs(beats[i] - line.at(i)) > STEADY_BEATS_TOLERANCE) return false;
        }

        return true;
    };

    /**
     * Gets the fitted beats with those of each steady section, and any not fitted within it, evenly
     * spaced on its line, which leaves out the little errors of the fits around each beat, and
     * carries the beats through breakdowns exactly.  The first and last sections go on to the
     * track's start and end, over beats not fitted, if those as first found are near the line too.
     */
    const straightenSteadySections = (fitted, beats) => {

        const result = fitted.slice();

        for (const { points, line } of getSteadySections(fitted)) {

            let from = points[0].x;
            let to = points[points.length - 1].x;

            if (fitted.slice(0, from).every(position => position === null) &&
                areBeatsNear(line, beats, 0, from)) {

                from = 0;
            }

            if (fitted.slice(to + 1).every(position => position === null) &&
                areBeatsNear(line, beats, to, beats.length - 1)) {

                to = beats.length - 1;
            }

            for (let i = from; i <= to; i++) {
                result[i] = line.at(i);
            }
        }

        return result;
    };

    return {
        STEADY_BEATS_TOLERANCE,
        joinSections,
        getSteadySections,
        straightenSteadySections
    };
})();
