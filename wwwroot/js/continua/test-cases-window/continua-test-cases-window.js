/**
 * The Test cases window: the tracks whose analyses have been checked, run against the analysis as
 * it is now, to see what it gets right, and exported or imported as a file.  Its parts are in the
 * files beside this.
 */
Continua.TestCasesWindow = (() => {

    "use strict";

    // The window's contents, while it's open.
    let contents = null;

    const removeContents = () => {

        contents?.remove();
        contents = null;
    };

    // The player goes back to the saved analysis of the track listened to, and moving on.
    const stopListening = () => {

        const listening = Continua.TestListening;

        if (listening.testCase) {

            Continua.Player.previewAnalysis(listening.testCase.trackId, null);
            Continua.Player.holdQueue("tests", false);
        }

        listening.testCase = null;
        listening.found = null;
        listening.isAnalysing = false;
    };

    const open = () => {

        Ren.PopupWindow(
            "continua-tests-window",
            (container) => {

                removeContents();
                contents = Continua.TestCasesWindowContents(container);

            },
            "Test cases",
            {
                // Most of the screen's height, for the table.
                width: Math.min(1400, window.innerWidth - 40),
                height: Math.max(460, window.innerHeight - 80),
                centred: true,
                // The grid scrolls its own rows.
                verticalScrollbar: false,
                horizontalScrollbar: false,
                popupReuseId: "continua-tests",
                onClose: () => {

                    removeContents();
                    stopListening();
                }
            });
    };

    Continua.Requests.continuaTestCasesWindow.handle(() => open());

    return { open };
})();
