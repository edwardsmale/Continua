/**
 * Compares an analysis with what a test case expects.
 */
Continua.TestComparison = (() => {

    "use strict";

    // A beat found within this of where it should be is right: the 3 slices of BeatMap's
    // tests.
    const BEAT_TOLERANCE = 3 * 512 / 44100;

    // How far out the BPM may be. Steady tracks corrected by hand differ by a little over 0.01 from
    // the tempo of their own beats.
    const BPM_TOLERANCE = 0.02;

    // The least of the expected phrase starts that must be found, as a fraction, for the rest to be
    // phrases divided up differently (see arePhrasesInStep).
    const MIN_PHRASES = 0.5;

    // Where a mix point other than the expected one is still valid (see checkMixPoint), in beats:
    // the least a mix lasts, one phrase, and how far into the track a mix-in may end, 48 bars.
    const SHORTEST_MIX = 16;
    const LATEST_MIX_IN_END = 192;

    // Gets whether each of the expected times has one of the actual times near it.
    const getMatched = (expected, actual) => {

        let j = 0;

        return expected.map(time => {

            while (j < actual.length - 1 && actual[j + 1] <= time) {
                j++;
            }

            return [actual[j], actual[j + 1]]
                .some(value => value !== undefined && Math.abs(value - time) <= BEAT_TOLERANCE);
        });
    };

    // The fraction of the expected times that have one of the actual times near them.
    const matchedFraction = (expected, actual) => {

        if (!expected.length) return actual.length ? 0 : 1;

        return getMatched(expected, actual).filter(Boolean).length / expected.length;
    };

    /**
     * Gets a value indicating whether the phrases found fit those expected.  There may be more than
     * one right way to divide a passage into phrases, so they may differ, so long as they come back
     * into step: only the very last may be out, as the track ends there.
     */
    const arePhrasesInStep = (expected, actual) => {

        const matched = getMatched(expected, actual);

        return matchedFraction(expected, actual) >= MIN_PHRASES &&
            matched.lastIndexOf(true) >= matched.length - 2;
    };

    /**
     * Gets the BPM of some expected beats from a time on, as the slope of the line from the first
     * that fits the rest best, as the analysis does for a mix point, or null if there are too few.
     */
    const getBpmFrom = (beats, time, count) => {

        const start = beats.findIndex(beat => beat >= time - BEAT_TOLERANCE);
        const values = start === -1 ? [] : beats.slice(start, start + count);

        if (values.length < SHORTEST_MIX) return null;

        let sum = 0;
        let sumOfSquares = 0;

        values.forEach((value, i) => {

            sum += i * (value - values[0]);
            sumOfSquares += i * i;
        });

        return 60 * sumOfSquares / sum;
    };

    /**
     * Gets how far out the BPM is.  A track's is that at its mix-out, so where the analysis found
     * another that's valid, in a track whose tempo isn't steady, it's compared with the expected
     * beats' there, if that's nearer.
     */
    const getBpmError = (expected, actual, mixOut) => {

        if (!expected.bpm || !actual.bpm) return null;

        const error = actual.bpm - expected.bpm;
        const bpm = mixOut === "valid" && actual.mixOut
            ? getBpmFrom(expected.beats, actual.mixOut.time, actual.mixOut.beats)
            : null;

        return bpm && Math.abs(actual.bpm - bpm) < Math.abs(error) ? actual.bpm - bpm : error;
    };

    const timesOf = (beats, indexes) => indexes.map(index => beats[index])
        .filter(time => time !== undefined);

    /**
     * Checks a mix point an analysis found.  A track has several places it can be mixed at, so one
     * that differs from the test case's is still valid if, by the test case's own beats and phrases
     * (not the analysis's, which may be wrong), it starts on a phrase start, lasts a phrase or
     * more, at least half of it within the track, and is in a sensible part of it: a mix-in ends
     * within the first 48 bars, and a mix-out starts in the second half, after the mix-in has
     * ended.
     *
     * @param {string} key - "mixIn" or "mixOut".
     * @returns {string|null} "same" as the test case's, "valid" though it differs, or null if it's
     *   wrong.
     */
    const checkMixPoint = (expected, actual, key) => {

        const point = actual[key];

        if (!expected[key]) return point ? null : "same";
        if (!point) return null;

        const isNear = (time) => Math.abs(point.time - time) <= BEAT_TOLERANCE;

        if (isNear(expected[key].time)) return "same";

        // A mix-in may start before the track does, so on the phrases there'd be there.
        const first = expected.phraseStarts[0] ?? 0;
        const phraseBeats = Continua.Downbeats.getPhraseBeats(expected);
        const phraseStarts = key === "mixIn"
            ? [3, 2, 1].map(count => first - count * phraseBeats).concat(expected.phraseStarts)
            : expected.phraseStarts;
        const start = phraseStarts.find(index => index < expected.beats.length &&
            isNear(Continua.Downbeats.getBeatTime(expected, index)));

        if (start === undefined) return null;

        const end = start + point.beats;

        const half = point.beats / 2;

        if (point.beats < SHORTEST_MIX || start + half < 0 ||
            end - half > expected.beats.length) {

            return null;
        }

        const isWellPlaced = key === "mixIn"
            ? end <= LATEST_MIX_IN_END
            : start >= expected.beats.length / 2 &&
                (!actual.mixIn || point.beatIndex >= actual.mixIn.beatIndex + actual.mixIn.beats);

        return isWellPlaced ? "valid" : null;
    };

    /**
     * Compares an analysis with a test case's expected results.
     */
    const compare = (expected, actual) => {

        const beatsFound = matchedFraction(expected.beats, actual.beats);
        const extraBeats = 1 - matchedFraction(actual.beats, expected.beats);
        const downbeats = matchedFraction(
            Continua.Downbeats.getTimes(expected),
            Continua.Downbeats.getTimes(actual));
        const expectedPhrases = timesOf(expected.beats, expected.phraseStarts);
        const actualPhrases = timesOf(actual.beats, actual.phraseStarts);
        const mixOut = checkMixPoint(expected, actual, "mixOut");

        const result = {
            bpmError: getBpmError(expected, actual, mixOut),
            beatsFound,
            extraBeats,
            downbeats,
            phrases: matchedFraction(expectedPhrases, actualPhrases),
            arePhrasesInStep: arePhrasesInStep(expectedPhrases, actualPhrases),
            mixIn: checkMixPoint(expected, actual, "mixIn"),
            mixOut
        };

        result.passed =
            result.bpmError !== null && Math.abs(result.bpmError) < BPM_TOLERANCE &&
            beatsFound >= 0.95 && extraBeats <= 0.05 && downbeats >= 0.95 &&
            result.arePhrasesInStep && result.mixIn !== null && result.mixOut !== null;

        return result;
    };

    return {
        BEAT_TOLERANCE,
        BPM_TOLERANCE,
        timesOf,
        compare
    };
})();
