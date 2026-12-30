/**
 * Exports the test cases to a file, and imports them.
 */
Continua.TestCasesFiles = (() => {

    "use strict";

    const TEST_CASES_FORMAT = "ContinuaTestCases";

    // What files exported before the player was called Continua say.
    const EARLIER_TEST_CASES_FORMAT = "TemperTestCases";

    const exportJson = async () => JSON.stringify(
        {
            format: TEST_CASES_FORMAT,
            version: 1,
            testCases: await Continua.TestCases.getAll()
        },
        null,
        1);

    /**
     * Imports test cases exported from here or another computer, matching each to a track in
     * the library by its id, or else by artist, title and duration.
     *
     * @returns {object} The number imported and the number with no matching track.
     */
    const importJson = async (json) => {

        const data = JSON.parse(json);

        if (![TEST_CASES_FORMAT, EARLIER_TEST_CASES_FORMAT].includes(data.format)) {
            throw new Error("That isn't a file of Continua test cases.");
        }

        let imported = 0;
        let unmatched = 0;

        for (const testCase of data.testCases) {

            let track = Continua.Library.getTrack(testCase.trackId);

            track ??= Continua.Library.getTracks().find(item =>
                item.title === testCase.title && item.artist === testCase.artist &&
                (!item.duration || !testCase.duration ||
                    Math.abs(item.duration - testCase.duration) < 2));

            if (!track) {

                unmatched++;
                continue;
            }

            // Its corrections are for testing against, and not for this track's own analysis.
            await Continua.Store.put(
                "testCases",
                {
                    ...testCase,
                    trackId: track.id,
                    restoredTo: track.id
                });
            imported++;
        }

        Continua.TestCases.changed();

        return { imported, unmatched };
    };

    return { exportJson, importJson };
})();
