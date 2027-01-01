/**
 * The Analysis window's buttons, under its waveform.
 */
Continua.AnalysisWindowControls = (view) => {

    "use strict";

    const { h, iconButton, showError, textButton } = Continua.Elements;

    const shiftGroup = (label, onLeft, onRight, unit) =>
        h(
            "span",
            { class: "continua-analysis__shift" },
            h("span", { class: "continua-analysis__shift-label" }, label),
            iconButton(
                "left",
                label + ": a " + unit + " earlier",
                onLeft,
                "continua-icon-button--small"),
            iconButton(
                "right",
                label + ": a " + unit + " later",
                onRight,
                "continua-icon-button--small"));

    // One moved by an amount that's larger with Shift, and smaller with Ctrl.
    const amountGroup = (label, content, titles, amounts, onMove) => {

        const [usual, large, small] = amounts;
        const getAmount = (event) => event.shiftKey ? large : event.ctrlKey ? small : usual;

        return h(
            "span",
            { class: "continua-analysis__shift" },
            h("span", { class: "continua-analysis__shift-label" }, label),
            iconButton(
                "left",
                label + ": " + titles[0],
                (event) => onMove(-getAmount(event)),
                "continua-icon-button--small"),
            content,
            iconButton(
                "right",
                label + ": " + titles[1],
                (event) => onMove(getAmount(event)),
                "continua-icon-button--small"));
    };

    // In seconds.
    const BEAT_MOVES = [0.01, 0.05, 0.001];
    const BEAT_MOVES_TEXT = "10 milliseconds (with Shift, 50; with Ctrl, 1)";

    // In BPM.
    const TEMPO_CHANGES = [0.1, 1, 0.01];
    const TEMPO_CHANGES_TEXT = "by 0.1 BPM (with Shift, 1; with Ctrl, 0.01)";

    // In beats.
    const RANGE_CHANGES = [4, 32, 1];
    const RANGE_CHANGES_TEXT = "by a bar (with Shift, 8; with Ctrl, a beat)";

    view.corrections.evenOutElement.append(
        iconButton(
            "left",
            "Space the section's beats evenly, with one fewer",
            () => view.corrections.evenOut(-1),
            "continua-icon-button--small"),
        textButton(
            "Even out the section",
            () => view.corrections.evenOut(0),
            "continua-analysis__even-out",
            "Space the section's beats evenly, at about the tempo around it, adding or taking " +
                "out any that are missing or spare.  Shift+click the waveform to select from the " +
                "cursor to there."),
        iconButton(
            "right",
            "Space the section's beats evenly, with one more",
            () => view.corrections.evenOut(1),
            "continua-icon-button--small"));

    const element =
        h(
            "div",
            { class: "continua-analysis" },
            view.waveform.summary,
            h(
                "div",
                { class: "continua-waveform" },
                view.waveform.canvas,
                view.waveform.canvasLines.element),
            h(
                "div",
                { class: "continua-analysis__controls" },
                h(
                    "span",
                    { class: "continua-analysis__group" },
                    textButton("Play from the cursor", () => view.playback.playFrom(view.cursor)),
                    textButton(
                        "Play from the mix-in",
                        () => view.working.mixIn &&
                            view.playback.playFrom(Math.max(0, view.working.mixIn.time - 2))),
                    textButton(
                        "Play from the mix-out",
                        () => view.working.mixOut &&
                            view.playback.playFrom(Math.max(0, view.working.mixOut.time - 2))),
                    view.playback.playPauseButton),
                h(
                    "span",
                    { class: "continua-analysis__group" },
                    h(
                        "label",
                        {
                            class: "continua-analysis__toggle",
                            title: "Click on the beats, with different clicks for downbeats and " +
                                "phrase starts"
                        },
                        view.playback.clicksBox,
                        "Clicks"))),
            view.mixPoints.element,
            h(
                "div",
                { class: "continua-analysis__controls" },
                h(
                    "span",
                    { class: "continua-analysis__group" },
                    amountGroup(
                        "Beats",
                        null,
                        ["all earlier, by " + BEAT_MOVES_TEXT, "all later, by " + BEAT_MOVES_TEXT],
                        BEAT_MOVES,
                        view.corrections.nudgeBeats),
                    amountGroup(
                        "Beats from the cursor",
                        null,
                        ["earlier, by " + BEAT_MOVES_TEXT, "later, by " + BEAT_MOVES_TEXT],
                        BEAT_MOVES,
                        view.corrections.nudgeBeatsFromCursor),
                    amountGroup(
                        "Tempo from the cursor, or of the section",
                        view.corrections.tempoText,
                        ["slower, " + TEMPO_CHANGES_TEXT, "faster, " + TEMPO_CHANGES_TEXT],
                        TEMPO_CHANGES,
                        view.corrections.changeTempo),
                    view.corrections.evenOutElement,
                    amountGroup(
                        "First beat",
                        null,
                        [
                            "have the beats start sooner, " + RANGE_CHANGES_TEXT,
                            "have the beats start later, " + RANGE_CHANGES_TEXT
                        ],
                        RANGE_CHANGES,
                        (beats) => view.corrections.extendBeats(true, -beats)),
                    amountGroup(
                        "Last beat",
                        null,
                        [
                            "have the beats end sooner, " + RANGE_CHANGES_TEXT,
                            "have the beats end later, " + RANGE_CHANGES_TEXT
                        ],
                        RANGE_CHANGES,
                        (beats) => view.corrections.extendBeats(false, beats)),
                    shiftGroup(
                        "Downbeat",
                        () => view.corrections.shiftDownbeats(-1),
                        () => view.corrections.shiftDownbeats(1),
                        "beat"),
                    shiftGroup(
                        "Downbeats from the cursor",
                        () => view.corrections.shiftDownbeatsFromCursor(-1),
                        () => view.corrections.shiftDownbeatsFromCursor(1),
                        "beat"),
                    shiftGroup(
                        "Phrases",
                        () => view.corrections.shiftPhrases(-1),
                        () => view.corrections.shiftPhrases(1),
                        "bar"),
                    shiftGroup(
                        "Phrases from the cursor",
                        () => view.corrections.shiftPhrasesFromCursor(-1),
                        () => view.corrections.shiftPhrasesFromCursor(1),
                        "bar"),
                    shiftGroup(
                        "Mix-in",
                        () => view.corrections.shiftPoint("mixIn", -1),
                        () => view.corrections.shiftPoint("mixIn", 1),
                        "bar"),
                    shiftGroup(
                        "Mix-out",
                        () => view.corrections.shiftPoint("mixOut", -1),
                        () => view.corrections.shiftPoint("mixOut", 1),
                        "bar")),
                h(
                    "span",
                    { class: "continua-analysis__group" },
                    view.corrections.undoButton,
                    view.corrections.saveButton,
                    textButton("Analyse again", async () => {

                        try {

                            const fresh = await Continua.Analyser.reanalyse(view.trackId);

                            // Without the corrections it was showing.
                            Continua.Player.previewAnalysis(view.trackId, null);

                            view.working = Continua.AnalysisWindow.copyAnalysis(fresh);
                            view.analysis = fresh;
                            view.corrections.reset();
                            view.waveform.draw();
                        }
                        catch (error) {

                            showError(error);
                        }
                    }),
                    textButton(
                        "Add to the test cases",
                        async () => {

                            if (view.isChanged) await view.corrections.save();

                            await Continua.TestCases.add(view.trackId, view.working);
                            Ren.PopupSuccessMessage("Added to the test cases");
                        },
                        null,
                        "Keep this analysis, as checked by ear, to test the analysis against"))));

    return { element };
};
