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
            h(
                "div",
                { class: "continua-analysis__controls" },
                h(
                    "span",
                    { class: "continua-analysis__group" },
                    h(
                        "span",
                        { class: "continua-analysis__shift" },
                        h("span", { class: "continua-analysis__shift-label" }, "Beats"),
                        iconButton(
                            "left",
                            "Beats: all a millisecond earlier (with Shift, 10)",
                            (event) => view.corrections.nudgeBeats(event.shiftKey ? -0.01 : -0.001),
                            "continua-icon-button--small"),
                        iconButton(
                            "right",
                            "Beats: all a millisecond later (with Shift, 10)",
                            (event) => view.corrections.nudgeBeats(event.shiftKey ? 0.01 : 0.001),
                            "continua-icon-button--small")),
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
                    view.corrections.saveButton,
                    textButton("Analyse again", async () => {

                        try {

                            const fresh = await Continua.Analyser.reanalyse(view.trackId);

                            // Without the corrections it was showing.
                            Continua.Player.previewAnalysis(view.trackId, null);

                            view.working = Continua.AnalysisWindow.copyAnalysis(fresh);
                            view.analysis = fresh;
                            view.isChanged = false;
                            view.fromCursor = null;
                            view.corrections.saveButton.disabled = true;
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
