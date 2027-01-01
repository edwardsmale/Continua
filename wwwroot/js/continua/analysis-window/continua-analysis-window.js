/**
 * The Analysis window: a track's waveform close up, with its beats, downbeats, phrases and mix
 * points, to hear (as clicks over the track) and correct, and to save as a test case. Its parts are
 * in the files beside this.
 */
Continua.AnalysisWindow = (() => {

    "use strict";

    const { showError } = Continua.Elements;

    // Whether the player was clicking on the beats before the window opened, to go back to when it
    // closes, or null when it isn't open.
    let wasClicking = null;

    // Gets the track's analysis, analysing it first if need be, or null, having said so, if it
    // can't be.
    const getAnalysis = async (track) => {

        try {

            const analysis = await Continua.Analyser.getAnalysis(track.id);

            if (analysis) return analysis;

            Continua.LibraryLongTracks.check(track);

            Ren.PopupSuccessMessage(
                "Analysing " + Ren.HtmlUtils.escapeHtml(track.title) + "…",
                { closeWhenFocusLost: true });

            return await Continua.AnalysisQueue.ensure(track.id);
        }
        catch (error) {

            showError(error);

            return null;
        }
    };

    /**
     * Gets a copy of an analysis to make corrections to, until they're saved.
     */
    const copyAnalysis = (analysis) => ({
        ...JSON.parse(JSON.stringify({ ...analysis, overview: null })),
        overview: analysis.overview
    });

    const open = async (trackId) => {

        const track = Continua.Library.getTrack(trackId);

        if (!track) return;

        const analysis = await getAnalysis(track);

        if (!analysis) return;

        const working = copyAnalysis(analysis);

        // What the window's parts share.
        const view = {
            trackId,
            track,
            analysis,
            // The analysis with its corrections, and whether it has any that haven't been saved.
            working,
            isChanged: false,
            // The times the waveform shows.
            from: 0,
            to: 30,
            cursor: Math.max(0, working.mixIn?.time ?? 0),
            // Where the section from the cursor ends, or null if it's the end of the track.
            sectionEnd: null,
            // The moves being made from the cursor, by pressing the same control several times (see
            // shiftFromCursor), or null.
            fromCursor: null
        };

        // The clicks are on when the window opens (but not when it's open already, showing another
        // track, so as to keep what was chosen in it).
        if (wasClicking === null) {

            wasClicking = Continua.Player.getState().isClicking;
            Continua.Player.setIsClicking(true);
        }

        Ren.PopupWindow(
            "continua-analysis-window",
            (container) => {

                view.waveform = Continua.AnalysisWindowWaveform(view);
                view.playback = Continua.AnalysisWindowPlayback(view);
                view.corrections = Continua.AnalysisWindowCorrections(view);
                view.mixPoints = Continua.AnalysisWindowMixPoints(view);
                view.controls = Continua.AnalysisWindowControls(view);

                container.append(view.controls.element);

            },
            "Analysis: " + (track.title || "Untitled"),
            {
                width: 1100,
                height: 520,
                centred: true,
                popupReuseId: "continua-analysis",
                // Escape mustn't lose corrections that haven't been saved.
                disableCloseOnEscape: () => view.isChanged,
                // The player goes back to the saved analysis, its clicks as they were, and moving
                // on.
                onClose: () => {

                    Continua.Player.previewAnalysis(trackId, null);
                    Continua.Player.holdQueue("analysis", false);

                    if (wasClicking !== null) Continua.Player.setIsClicking(wasClicking);

                    wasClicking = null;
                }
            });
    };

    Continua.Requests.continuaAnalysisWindow.handle((trackId) => open(trackId).catch(showError));

    return { open, copyAnalysis };
})();
