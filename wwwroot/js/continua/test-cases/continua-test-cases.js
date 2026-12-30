/**
 * The test cases: tracks whose beats, downbeats, phrases and mix points have been checked (and
 * corrected) by ear, kept with what they should be, against which the analysis is tested.  They can
 * be exported to a file, and imported on another computer, where they're matched to its tracks by
 * artist, title and duration.
 *
 * A test case can be marked as verified (its verifiedOn is when, or null): the whole track has been
 * listened to with the corrected beats, and they're right.
 */
Continua.TestCases = (() => {

    "use strict";

    const changed = () => Continua.Events.continuaTestCasesChanged.notify();

    const getAll = () => Continua.Store.getAll("testCases");

    const expectedFrom = (analysis) => ({
        bpm: analysis.bpm,
        beats: analysis.beats.slice(),
        firstDownbeat: analysis.firstDownbeat,
        // Only if they're not simply every fourth beat (see Continua.Downbeats).
        ...(analysis.downbeats && { downbeats: analysis.downbeats.slice() }),
        phraseStarts: analysis.phraseStarts.slice(),
        mixIn: analysis.mixIn && {
            beatIndex: analysis.mixIn.beatIndex,
            time: analysis.mixIn.time,
            beats: analysis.mixIn.beats
        },
        mixOut: analysis.mixOut && {
            beatIndex: analysis.mixOut.beatIndex,
            time: analysis.mixOut.time,
            beats: analysis.mixOut.beats
        }
    });

    const add = async (trackId, analysis) => {

        const track = Continua.Library.getTrack(trackId);
        const expected = expectedFrom(analysis);
        const existing = await Continua.Store.get("testCases", trackId);

        // Still verified only if nothing has changed since it was listened to.
        const isUnchanged = !!existing &&
            JSON.stringify(existing.expected) === JSON.stringify(expected);

        await Continua.Store.put(
            "testCases",
            {
                trackId,
                title: track?.title || "",
                artist: track?.artist || "",
                duration: analysis.duration,
                savedOn: Date.now(),
                verifiedOn: isUnchanged ? existing.verifiedOn || null : null,
                expected
            });

        changed();
    };

    /**
     * Marks a test case as verified, or no longer so.
     */
    const setVerified = async (trackId, isVerified) => {

        const testCase = await Continua.Store.get("testCases", trackId);

        if (!testCase) return;

        await Continua.Store.put(
            "testCases",
            {
                ...testCase,
                verifiedOn: isVerified ? Date.now() : null
            });
        changed();
    };

    const remove = async (trackId) => {

        await Continua.Store.remove("testCases", trackId);
        Continua.TestRunner.forget(trackId);
        changed();
    };

    return {
        changed,
        getAll,
        expectedFrom,
        add,
        setVerified,
        remove
    };
})();
