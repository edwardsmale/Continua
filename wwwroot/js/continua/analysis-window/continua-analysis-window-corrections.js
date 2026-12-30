/**
 * Correcting an analysis by hand: moving its beats, downbeats, phrases and mix points, and saving
 * it.
 */
Continua.AnalysisWindowCorrections = (view) => {

    "use strict";

    const { showError, textButton } = Continua.Elements;

    const saveButton = textButton("Save corrections", () => save(), "continua-button--primary");

    // The player's clicks follow the corrections at once, before they're saved.
    const changedNow = () => {

        view.isChanged = true;
        view.fromCursor = null;
        saveButton.disabled = false;
        Continua.Player.previewAnalysis(view.trackId, view.working);
        view.waveform.draw();
    };

    const shiftPhrases = (bars) => {

        const count = view.working.beats.length;
        const downbeats = Continua.Downbeats.getIndexes(view.working);
        const shift = (list) =>
            list.map(index => Continua.Downbeats.moveByBars(downbeats, index, bars))
                .filter(index => index >= 0 && index < count);

        view.working.phraseStarts = shift(view.working.phraseStarts);
        view.working.eightBarStarts = shift(view.working.eightBarStarts || []);

        // A phrase start pushed off the start comes back on at the other end of its phrase.
        if (bars > 0 && view.working.phraseStarts[0] >= 16) {
            view.working.phraseStarts.unshift(view.working.phraseStarts[0] - 16);
        }

        changedNow();
    };

    const shiftDownbeats = (beats) => {

        Continua.Downbeats.shiftAll(view.working, beats);
        changedNow();
    };

    /**
     * Moves things from the cursor on, leaving those before it.  Each press of the same control,
     * until the cursor is next put somewhere, moves what the first did, by one more, from where it
     * was at first: so they're the same ones even once they've been moved past the cursor, and
     * moving them back puts everything back as it was.
     *
     * @param {function} shift - Given the analysis, the first beat from the cursor on, and how far
     * to move by in all.
     */
    const shiftFromCursor = (shift, by) => {

        if (view.fromCursor?.shift !== shift) {

            // A beat the cursor is on counts as from it, give or take rounding.
            const index = view.working.beats.findIndex(time => time >= view.cursor - 0.005);

            if (index === -1) return;

            const { firstDownbeat, downbeats, phraseStarts, eightBarStarts, mixIn, mixOut } =
                view.working;

            view.fromCursor = {
                shift,
                index,
                by: 0,
                before: { firstDownbeat, downbeats, phraseStarts, eightBarStarts, mixIn, mixOut }
            };
        }

        const moves = view.fromCursor;

        moves.by += by;
        Object.assign(view.working, moves.before);
        keepMixPointsOnBeats();
        shift(view.working, moves.index, moves.by);
        changedNow();
        view.fromCursor = moves;
    };

    // For a track with an odd bar.  Four beats on, the downbeats are back where they were.
    const moveDownbeats = (analysis, index, beats) =>
        Continua.Downbeats.shiftDownbeatsFrom(analysis, index, beats % 4);

    const shiftDownbeatsFromCursor = (beats) => shiftFromCursor(moveDownbeats, beats);

    // For a track with an extra bar, or a 3 or 5-bar phrase.
    const shiftPhrasesFromCursor = (bars) =>
        shiftFromCursor(Continua.Downbeats.shiftPhrasesFrom, bars);

    const shiftPoint = (key, bars) => {

        const point = view.working[key];

        if (!point) return;

        point.beatIndex = Math.max(
            0,
            Math.min(
                view.working.beats.length - 1,
                Continua.Downbeats.moveByBars(
                    Continua.Downbeats.getIndexes(view.working),
                    point.beatIndex,
                    bars)));
        point.time = view.working.beats[point.beatIndex];
        changedNow();
    };

    // The mix points stay on their beats as the beats move.
    const keepMixPointsOnBeats = () => {

        for (const key of ["mixIn", "mixOut"]) {

            const point = view.working[key];

            if (point && view.working.beats[point.beatIndex] !== undefined) {
                point.time = view.working.beats[point.beatIndex];
            }
        }
    };

    /**
     * Moves every beat (and the mix points with them) by seconds, as for a track found a
     * little early or late throughout.
     */
    const nudgeBeats = (seconds) => {

        view.working.beats = view.working.beats.map(beat => Math.max(0, beat + seconds));
        keepMixPointsOnBeats();
        changedNow();
    };

    const save = async () => {

        try {

            await Continua.Analyser.saveCorrected(view.trackId, { ...view.working });
            view.analysis = view.working;
            Continua.Player.useSavedAnalysis(view.trackId, view.working);
            view.isChanged = false;
            saveButton.disabled = true;
            Ren.PopupSuccessMessage("Corrections saved");
        }
        catch (error) {

            showError(error);
        }
    };

    saveButton.disabled = true;

    return {
        saveButton,
        shiftPhrases,
        shiftDownbeats,
        shiftDownbeatsFromCursor,
        shiftPhrasesFromCursor,
        shiftPoint,
        nudgeBeats,
        save
    };
};
