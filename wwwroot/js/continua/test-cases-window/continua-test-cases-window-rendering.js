/**
 * Shows the test cases, and how their tests stand.
 */
Continua.TestCasesWindowRendering = (view) => {

    "use strict";

    const { h } = Continua.Elements;

    const summary = h("div", { class: "continua-tests__summary" });

    const none = h("p", { class: "continua-tests__none", hidden: true },
        "No test cases yet.  Open a track's analysis, check it by ear (correcting it if need be), and add it to the test cases.");

    const getTest = (testCase) => {

        const entry = Continua.TestRunner.getResult(testCase);

        return { testCase, entry, result: entry?.result, isPending: !!(entry?.isRunning || entry?.isWaiting) };
    };

    const render = async () => {

        const testCases = await Continua.TestCases.getAll();

        if (!view.grid.gridElement.isConnected) return;

        view.shown.clear();
        testCases.forEach(testCase => view.shown.set(testCase.trackId, testCase));

        const tests = testCases.map(getTest);

        // While tests are running, only the cells are redrawn, so that the rows stay where they are.  The
        // grid's data, which it sorts and filters by, follows once they've finished.
        const isRunning = tests.some(({ isPending }) => isPending);
        const caseData = JSON.stringify(testCases.map(({ trackId, savedOn, verifiedOn }) => [trackId, savedOn, verifiedOn]));
        const data = { caseData, all: caseData + JSON.stringify(tests.map(test => view.columns.COLUMNS.map(({ getValue }) => getValue(test)))) };

        none.hidden = testCases.length > 0;

        if (!testCases.length) view.grid.destroyGrid();
        else if (!view.visualisation) {

            view.grid.setData(tests);
            view.grid.createGrid();
            view.shownData = data;
        }
        else if (data.caseData !== view.shownData.caseData || (!isRunning && data.all !== view.shownData.all)) {

            view.grid.setData(tests);
            view.grid.recreateGrid();
            view.shownData = data;
        }
        else view.grid.gridElement.querySelectorAll(".continua-tests__cell").forEach(view.grid.fillCell);

        const done = tests.filter(({ result }) => result);
        const passed = done.filter(({ result }) => result.passed).length;
        const verified = testCases.filter(testCase => testCase.verifiedOn).length;

        summary.textContent = (done.length ? passed + " of " + done.length + " passed" : testCases.length + " test cases") +
            (testCases.length ? ", " + verified + " of " + testCases.length + " verified" : "");
    };

    return {
        summary,
        none,
        getTest,
        render
    };
};
