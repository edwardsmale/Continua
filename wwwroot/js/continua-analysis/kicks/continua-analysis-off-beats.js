/**
 * Moves beats that were found half way between the kicks onto them.
 */
Continua.AnalysisOffBeats = (() => {

    "use strict";

    const { SAMPLE_RATE, SLICE_LENGTH } = Continua.AnalysisConstants;
    const { toSeconds } = Continua.AnalysisNumbers;

    // Kicks are clear (see countClearKicks) where, over CLEAR_KICK_BEATS beats, there's this much
    // of a thump (see getThump) on them, and this many times what there is half a beat from them,
    // with attacks at least as sharp: as where the kick plays without the bass.  An off-beat bass
    // line has less, or starts more softly.
    const CLEAR_KICK_BEATS = 32;
    const CLEAR_KICK_THUMP = 3;
    const CLEAR_KICK_MARGIN = 3;

    // The beats are moved half a beat if the kicks are clear there in this many places at least,
    // and in this many times as many as where they are.
    const MIN_CLEAR_KICKS = 2;
    const OFF_BEAT_MARGIN = 2;

    // For the beats to have slipped half a beat between two steady sections: the most beats between
    // them, how much their tempos may differ (as a fraction), and how far from a half the number of
    // beats may be (or, for them to be counted again, from a whole number).
    const MAX_SLIP_BEATS = 64;
    const SLIP_TEMPO_TOLERANCE = 0.001;
    const SLIP_TOLERANCE = 0.1;

    // The positions halfway from each beat to the next.
    const getHalfway = (beats) => {

        const last = beats.length - 1;

        return beats.map((beat, i) => i < last
            ? (beat + beats[i + 1]) / 2
            : beat + (beat - beats[i - 1]) / 2);
    };

    /**
     * Gets the number of places where the kicks are clear, on the beats and half a beat from them.
     * What's on the beats over a whole track doesn't tell them apart, as an off-beat bass line may
     * have more of a thump than the kicks it plays with.
     */
    const countClearKicks = (beats, envelopes) => {

        const reach = Math.round(Continua.AnalysisKickChoosing.KICK_WIDE_SEARCH_MS / 1000 *
            SAMPLE_RATE / SLICE_LENGTH);

        // The most thump there is around the positions, as the beats may be a little early or late,
        // and the sharpest the attacks are.
        const measure = (positions) => {

            const result = { thump: -Infinity, sharpness: 0 };

            for (let shift = -reach; shift <= reach; shift++) {

                const shifted = positions.map(position => position + shift);

                result.thump = Math.max(
                    result.thump,
                    Continua.AnalysisKickMeasures.getThump(envelopes, shifted));
                result.sharpness = Math.max(
                    result.sharpness,
                    Continua.AnalysisKickMeasures.getAttackSharpness(envelopes, shifted));
            }

            return result;
        };

        const halfway = getHalfway(beats);
        const counts = { onBeat: 0, offBeat: 0 };
        const isClear = (x, y) => x.thump >= CLEAR_KICK_THUMP &&
            x.thump >= y.thump * CLEAR_KICK_MARGIN && x.sharpness >= y.sharpness;

        for (let i = 0; i + CLEAR_KICK_BEATS <= beats.length; i += CLEAR_KICK_BEATS) {

            const onBeat = measure(beats.slice(i, i + CLEAR_KICK_BEATS));
            const offBeat = measure(halfway.slice(i, i + CLEAR_KICK_BEATS));

            if (isClear(onBeat, offBeat)) {
                counts.onBeat++;
            }
            else if (isClear(offBeat, onBeat)) {
                counts.offBeat++;
            }
        }

        return counts;
    };

    /**
     * Gets the beats without a slip of half a beat, or null if there's none: where they have the
     * same tempo before and after a few beats at another, but so many beats and a half apart, as
     * when the beats found went from the kicks to the off-beats.  Those after it are moved half a
     * beat later.
     */
    const getBeatsWithoutSlip = (beats, envelopes) => {

        const sections = Continua.AnalysisSteadySections.getSteadySections(beats);

        for (let i = 0; i < sections.length - 1; i++) {

            for (let j = i + 1; j < sections.length; j++) {

                const { points, line } = sections[i];
                const later = sections[j];
                const last = points[points.length - 1].x;
                const first = later.points[0].x;

                if (first - last > MAX_SLIP_BEATS) break;

                const beatLength = line.at(1) - line.at(0);
                const laterBeatLength = later.line.at(1) - later.line.at(0);
                const distance = (later.line.at(first) - line.at(last)) / beatLength;
                const count = Math.floor(distance) + 1;

                if (Math.abs(laterBeatLength / beatLength - 1) > SLIP_TEMPO_TOLERANCE ||
                    Math.abs(distance - count + 0.5) > SLIP_TOLERANCE) {

                    continue;
                }

                // Not if the kicks are clear on the beats both before and after, or on neither:
                // they did move.
                const before = countClearKicks(beats.slice(points[0].x, last + 1), envelopes);
                const after = countClearKicks(
                    beats.slice(first, later.points[later.points.length - 1].x + 1),
                    envelopes);

                if (Math.max(before.onBeat + after.offBeat, before.offBeat + after.onBeat) <
                    Math.max(before.onBeat + after.onBeat, before.offBeat + after.offBeat)) {

                    continue;
                }

                const moved = getHalfway(beats.slice(first));
                const step = (moved[0] - beats[last]) / count;
                const between = Array.from(
                    { length: count - 1 },
                    (_, k) => beats[last] + step * (k + 1));

                return beats.slice(0, last + 1).concat(between, moved);
            }
        }

        return null;
    };

    /**
     * Moves the beats that are on the off-beats onto the kicks: those after a slip of half a beat,
     * and then all of them, if the kicks are clear half a beat from them.  It's done before the
     * downbeats and phrases are found, as those go by what's on each beat.
     */
    const moveOffBeatsOntoKicks = (a, envelopes) => {

        let beats = a.beats;

        for (let round = 0; round < Continua.AnalysisRecounting.MAX_RECOUNTS; round++) {

            const withoutSlip = getBeatsWithoutSlip(beats, envelopes);

            if (!withoutSlip) break;

            beats = withoutSlip;
            a.warnings.push("The beats slipped half a beat, and were put back");
        }

        const { onBeat, offBeat } = countClearKicks(beats, envelopes);
        if (offBeat >= MIN_CLEAR_KICKS && offBeat >= onBeat * OFF_BEAT_MARGIN) {

            beats = getHalfway(beats);
            a.warnings.push("Moved half a beat, from the off-beats onto the kicks");
        }

        if (beats === a.beats) return;

        // The last may now be beyond the end of the track.
        if (toSeconds(beats[beats.length - 1]) * 1000 >= envelopes.low.length) {
            beats = beats.slice(0, -1);
        }

        a.beats = beats;
        a.beatyBits = Continua.AnalysisBeatyBits.beatyBitsFromBeats(a);
        Continua.AnalysisBeatsFilling.generateExtendedBeats(a);
    };

    return { SLIP_TEMPO_TOLERANCE, SLIP_TOLERANCE, moveOffBeatsOntoKicks };
})();
