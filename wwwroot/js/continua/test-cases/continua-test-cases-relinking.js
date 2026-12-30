/**
 * Finds the test cases' tracks when they've been added to the library again, and restores their
 * corrections.
 */
Continua.TestCasesRelinking = (() => {

    "use strict";

    /**
     * Moves test cases that have lost their tracks to where those are now, if they've been added to
     * the library again, and restores their corrections.
     */
    const relink = async () => {

        const testCases = await Continua.TestCases.getAll();
        const lost = testCases.filter(testCase => Continua.Library.isLost(testCase.trackId));

        if (lost.length) {

            const find = Continua.LibraryTrackFinder.createTrackFinder();
            const taken = new Set(testCases.map(testCase => testCase.trackId));

            let isAnyMoved = false;

            for (const testCase of lost) {

                const track = find(testCase.trackId, testCase, (item) => !taken.has(item.id));

                if (!track) continue;

                taken.add(track.id);
                await Continua.Store.put("testCases", { ...testCase, trackId: track.id });
                await Continua.Store.remove("testCases", testCase.trackId);
                isAnyMoved = true;
            }

            if (isAnyMoved) Continua.TestCases.changed();
        }

        for (const { trackId } of await Continua.TestCases.getAll()) {
            await restoreCorrections(trackId);
        }
    };

    /**
     * Puts a test case's beats, phrases and mix points back in its track's analysis, if the track
     * has been taken out of the library, which loses its analysis, and added again since the test
     * case was saved.  It's only done once for a track (its id is kept as restoredTo), so that
     * analysing it again still throws its corrections away.
     */
    const restoreCorrections = async (trackId) => {

        const testCase = await Continua.Store.get("testCases", trackId);
        const track = Continua.Library.getTrack(trackId);

        if (!testCase?.expected?.beats?.length || !track || testCase.restoredTo === trackId ||
            !(testCase.savedOn < track.addedOn)) {

            return;
        }

        // If it's not been analysed yet, it's done once it has.
        const analysis = await Continua.Analyser.getAnalysis(trackId);

        if (!analysis) return;

        await Continua.Store.put("testCases", { ...testCase, restoredTo: trackId });

        const { expected } = testCase;

        const isNeeded = !analysis.corrected &&
            Math.abs(analysis.duration - testCase.duration) < 2 &&
            JSON.stringify(Continua.TestCases.expectedFrom(analysis)) !== JSON.stringify(expected);

        if (!isNeeded) return;

        const mixPoint = (key) => expected[key] && { ...analysis[key], ...expected[key] };

        // The test case doesn't have which phrases start 8 bars, so they're those the analysis
        // found.
        const eightBarTimes = Continua.TestComparison.timesOf(
            analysis.beats,
            analysis.eightBarStarts || []);

        const isEightBarStart = (index) => eightBarTimes.some(time =>
            Math.abs(time - expected.beats[index]) <= Continua.TestComparison.BEAT_TOLERANCE);

        await Continua.Analyser.saveCorrected(
            trackId,
            {
                ...analysis,
                ...expected,
                mixIn: mixPoint("mixIn"),
                mixOut: mixPoint("mixOut"),
                eightBarStarts: expected.phraseStarts.filter(isEightBarStart)
            });
    };

    Continua.Events.continuaTrackAnalysed.handle((trackId) => {

        restoreCorrections(trackId).catch(error => console.error(error));
    });

    Continua.Events.continuaFoldersRead.handle(() => relink().catch(error => console.error(error)));

    return { relink };
})();
