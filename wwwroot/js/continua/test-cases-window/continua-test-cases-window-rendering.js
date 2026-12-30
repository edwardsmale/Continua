/**
 * Shows the test cases, and how their tests stand.
 */
Continua.TestCasesWindowRendering = (view) => {

    "use strict";

    const { h } = Continua.Elements;

    const summary = h("div", { class: "continua-tests__summary" });

    const none = h(
        "p",
        {
            class: "continua-tests__none",
            hidden: true
        },
        "No test cases yet.  Open a track's analysis, check it by ear (correcting it if need " +
        "be), and add it to the test cases.");

    const getTest = (testCase) => {

        const entry = Continua.TestRunner.getResult(testCase);

        return { testCase, entry, result: entry?.result, isPending: !!(entry?.isRunning ||
            entry?.isWaiting) };
    };

    const render = async () => {

        const testCases = await Continua.TestCases.getAll();

        if (!view.grid.gridElement.isConnected) return;

        view.shown.clear();
        testCases.forEach(testCase => view.shown.set(testCase.trackId, testCase));

        const tests = testCases.map(getTest);

        // While tests are running, only the cells are redrawn, so that the rows stay where they
        // are.  The grid's data, which it sorts and filters by, follows once they've finished.
        const isRunning = tests.some(({ isPending }) => isPending);
        const shownCases = JSON.stringify(
            testCases.map(({ trackId, savedOn, verifiedOn }) => [trackId, savedOn, verifiedOn]));

        none.hidden = testCases.length > 0;

        if (!testCases.length) {
            view.grid.destroyGrid();
        }
        else if (!view.visualisation) {

            view.grid.setData(tests);
            view.grid.createGrid();
        }
        else {

            if (!isRunning || shownCases !== view.shownCases) view.grid.updateData(tests);

            // What some cells show isn't in the data, such as whether their buttons can be clicked.
            view.grid.fillCells();
        }

        view.shownCases = shownCases;

        const done = tests.filter(({ result }) => result);
        const passed = done.filter(({ result }) => result.passed).length;
        const verified = testCases.filter(testCase => testCase.verifiedOn).length;

        summary.textContent = (done.length
            ? passed + " of " + done.length + " passed"
            : testCases.length + " test cases") +
            (testCases.length ? ", " + verified + " of " + testCases.length + " verified" : "");
    };

    return {
        summary,
        none,
        getTest,
        render
    };
};
