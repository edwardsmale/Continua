/**
 * The contents of the Test cases window.
 */
Continua.TestCasesWindowContents = (container) => {

    "use strict";

    const { h, showError, textButton } = Continua.Elements;

    // What the window's parts share: the test cases shown, by track id, which of them the grid's
    // data was last given, and the grid itself, once there is one.
    const view = { shown: new Map(), shownCases: null, visualisation: null };
    const listening = Continua.TestListening;

    view.columns = Continua.TestCasesWindowColumns(view);
    view.listening = Continua.TestCasesWindowListening(view);
    view.grid = Continua.TestCasesWindowGrid(view);
    view.rendering = Continua.TestCasesWindowRendering(view);
    view.files = Continua.TestCasesWindowFiles();

    const runAll = () => Continua.TestRunner.run().catch(showError);

    container.append(h(
        "div",
        { class: "continua-tests" },
        h(
            "div",
            { class: "continua-tests__top" },
            textButton("Run all the tests", runAll, "continua-button--primary"),
            textButton("Export…", view.files.exportFile),
            textButton("Import…", view.files.importFile),
            view.rendering.summary),
        view.listening.listenBar,
        h(
            "p",
            { class: "continua-tests__help" },
            "Each test analyses the track afresh and compares it with the analysis checked by " +
            "ear.  A beat counts as found within " +
            Math.round(Continua.TestComparison.BEAT_TOLERANCE * 1000) +
                " ms.  A test passes with the BPM within " + Continua.TestComparison.BPM_TOLERANCE +
                " of the expected beats' where it mixes out, 95% of the beats and downbeats, and " +
                "both mix points: those expected, or others that are valid too, which are shown " +
                "with their times.  The phrases may be divided up differently, so long as they " +
                "come back into step with those expected."),
        view.rendering.none,
        view.grid.gridElement));

    Continua.Events.continuaTestCasesChanged.handle(() => {

        view.rendering.render();
        view.listening.refreshListening().catch(showError);
    });

    Continua.Events.continuaTestResultsChanged.handle(() => {

        view.rendering.render();

        // The one being listened to, if it's been run again: its fresh beats are these now.
        const { testCase } = listening;
        const found = testCase && !listening.isAnalysing
            ? Continua.TestRunner.getResult(testCase)?.found
            : null;

        if (!found?.beats || found === listening.found) return;

        listening.found = found;

        if (view.listening.isListeningTrackPlaying()) {
            Continua.Player.previewAnalysis(testCase.trackId, view.listening.shownToPlayer());
        }
    });

    Continua.Events.continuaPlayerChanged.handle(view.listening.updatePlayListeningButton);

    view.rendering.render();
    view.listening.renderListenBar();

    return { remove: view.grid.remove };
};
