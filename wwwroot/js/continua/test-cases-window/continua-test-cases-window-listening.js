/**
 * Listening to a test case: its track, with clicks on the beats as corrected by hand or as the
 * analysis finds them afresh, switched between while it plays.
 */
Continua.TestCasesWindowListening = (view) => {

    "use strict";

    const { h, iconButton, showError, showPlayOrPause, textButton } = Continua.Elements;
    const { trackLabel } = Continua.Formatting;

    const listening = Continua.TestListening;

    const listenBar = h("div", { class: "continua-tests__listen" });

    // The test case's analysis as corrected by hand: the fresh one with the expected
    // results in place of its own.
    const correctedAnalysis = () => {

        const { expected } = listening.testCase;
        const found = listening.found;
        const point = (key) => expected[key] && { ...found[key], ...expected[key] };

        return { ...found, ...expected, mixIn: point("mixIn"), mixOut: point("mixOut") };
    };

    const shownToPlayer = () => listening.found &&
        (listening.which === "found" ? listening.found : correctedAnalysis());

    const isListeningTrackPlaying = () => !!listening.testCase &&
        Continua.Player.getState().current?.trackId === listening.testCase.trackId;

    const playListeningFrom = (time) => {

        const trackId = listening.testCase.trackId;

        // Clicks are needed to hear the beats.
        if (!Continua.Player.getState().isClicking) Continua.Player.setIsClicking(true);

        Continua.Player.previewAnalysis(trackId, shownToPlayer());

        if (isListeningTrackPlaying()) {

            Continua.Player.seek(time);

            // Asked to play, it does, even if it was paused.
            if (!Continua.Player.getState().isPlaying) Continua.Player.togglePause();
        }
        else {
            Continua.Player.playNow(trackId, time)
                .then(() => Continua.Player.previewAnalysis(trackId, shownToPlayer()))
                .catch(showError);
        }
    };

    // From a little before the mix-in, or from the start if there's none.
    const playListeningFromMixIn = () => {

        const { mixIn } = listening.testCase.expected;

        playListeningFrom(mixIn ? Math.max(0, mixIn.time - 2) : 0);
    };

    const choose = (which) => {

        listening.which = which;

        if (listening.found) {
            Continua.Player.previewAnalysis(listening.testCase.trackId, shownToPlayer());
        }

        renderListenBar();
    };

    // The bar's play or pause button: it pauses the track listened to, or plays it on from where it
    // was paused, or, if it's not in the player (as when it's ended), from its mix-in.
    const playListeningButton = iconButton(
        "play",
        "Play",
        () => {

            if (isListeningTrackPlaying()) {
                Continua.Player.togglePause();
            }
            else {
                playListeningFromMixIn();
            }
        },
        "continua-icon-button--filled");

    const updatePlayListeningButton = () => showPlayOrPause(
        playListeningButton,
        isListeningTrackPlaying() && Continua.Player.getState().isPlaying);

    // The bar has the same controls whatever it's doing, disabled when they can't be used, and one
    // line of text above them, so that it's always as tall and nothing below it moves.
    const renderListenBar = () => {

        const { testCase, isAnalysing } = listening;
        const expected = testCase?.expected;
        const hint =
            "Listen to a test case (the play button on its row) to compare your corrected beats " +
            "with those the analysis finds.";

        const radio = (which, text, title) => h(
            "label",
            {
                class: "continua-tests__choice",
                title
            },
            h(
                "input",
                {
                    type: "radio",
                    name: "continua-tests-beats",
                    checked: listening.which === which,
                    onChange: () => choose(which)
                }),
            text);

        const pointButton = (text, point) => {

            const button = textButton(text, () => playListeningFrom(Math.max(0, point.time - 2)));

            button.disabled = !point;

            return button;
        };

        const playing =
            h(
                "fieldset",
                { class: "continua-analysis__group continua-tests__controls" },
                textButton("Play from the start", () => playListeningFrom(0)),
                pointButton("From the mix-in", expected?.mixIn),
                pointButton("From the mix-out", expected?.mixOut),
                playListeningButton);

        const comparing =
            h(
                "fieldset",
                { class: "continua-analysis__group continua-tests__controls" },
                "Beats:",
                radio(
                    "corrected",
                    "Corrected",
                    "The beats as you corrected them, saved in the test case"),
                radio(
                    "found",
                    "Found by the analysis",
                    "The beats the analysis finds in the track now, before any correction"),
                textButton(
                    "Switch",
                    () => choose(listening.which === "found" ? "corrected" : "found"),
                    null,
                    "Switch between the two while it plays"),
                view.columns.verifiedBox(testCase || {}, "Verified"));

        playing.disabled = !testCase || isAnalysing;
        comparing.disabled = !testCase;

        updatePlayListeningButton();

        listenBar.innerHTML = "";
        listenBar.append(
            testCase
                ? h(
                    "strong",
                    { class: "continua-tests__listen-title" },
                    trackLabel(testCase) + (isAnalysing ? " (analysing…)" : ""))
                : h(
                    "span",
                    {
                        class: "continua-tests__listen-title continua-tests__listen-hint",
                        title: hint
                    },
                    hint),
            playing,
            comparing);
    };

    const listen = async (testCase) => {

        if (listening.testCase && listening.testCase.trackId !== testCase.trackId) {
            Continua.Player.previewAnalysis(listening.testCase.trackId, null);
        }

        listening.testCase = testCase;

        // Nothing follows it automatically meanwhile: the player stops at its end.
        Continua.Player.holdQueue("tests", true);

        // Only the mix points of a fresh analysis are kept once the page has been reloaded.
        const { found } = Continua.TestRunner.getResult(testCase) || {};

        listening.found = found?.beats ? found : null;
        listening.isAnalysing = false;

        // The fresh analysis comes from running the test, if it isn't here.
        if (!listening.found) {

            listening.isAnalysing = true;
            renderListenBar();

            await Continua.TestRunner.run([testCase.trackId]);

            if (listening.testCase?.trackId !== testCase.trackId) return;

            listening.isAnalysing = false;

            // The test case may have been corrected meanwhile (see refreshListening).
            const entry = Continua.TestRunner.getResult(listening.testCase);

            if (!entry?.found?.beats) {

                renderListenBar();
                showError(new Error(entry?.error || "The track couldn't be analysed"));
                return;
            }

            listening.found = entry.found;
        }

        renderListenBar();
        playListeningFromMixIn();
    };

    // The test case being listened to may have been verified, or corrected again meanwhile, in
    // which case the clicks follow the new corrections.
    const refreshListening = async () => {

        if (!listening.testCase) return;

        const fresh = (await Continua.TestCases.getAll())
            .find(testCase => testCase.trackId === listening.testCase.trackId);

        if (!fresh) return;

        const isCorrected = fresh.savedOn !== listening.testCase.savedOn;

        listening.testCase = fresh;

        if (isCorrected && listening.found && isListeningTrackPlaying()) {
            Continua.Player.previewAnalysis(fresh.trackId, shownToPlayer());
        }

        renderListenBar();
    };

    return {
        listenBar,
        shownToPlayer,
        isListeningTrackPlaying,
        updatePlayListeningButton,
        renderListenBar,
        listen,
        refreshListening
    };
};
