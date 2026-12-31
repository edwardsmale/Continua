/**
 * Correcting an analysis by hand: moving its beats, downbeats, phrases and mix points, changing its
 * tempo in places, and saving it.
 */
Continua.AnalysisWindowCorrections = (view) => {

    "use strict";

    const { h, showError, textButton } = Continua.Elements;

    // What the corrections change.
    const CORRECTED = [
        "beats",
        "bpm",
        "firstDownbeat",
        "downbeats",
        "phraseStarts",
        "eightBarStarts",
        "mixIn",
        "mixOut"
    ];

    const saveButton = textButton("Save corrections", () => save(), "continua-button--primary");

    // The mix points are copied, as they're changed in place.
    const takeSnapshot = () => Object.fromEntries(CORRECTED.map(key => {

        const value = view.working[key];
        const isPoint = value && (key === "mixIn" || key === "mixOut");

        return [key, isPoint ? { ...value } : value];
    }));

    // What it was before each of the corrections made since the window opened, and what it is now.
    let undoSteps = [];
    let latest = takeSnapshot();

    const undoButton = textButton("Undo", () => undo(), null, "Undo the last correction");

    // The player's clicks follow the corrections at once, before they're saved.
    const showChange = () => {

        latest = takeSnapshot();
        undoButton.disabled = !undoSteps.length;
        view.isChanged = true;
        view.fromCursor = null;
        saveButton.disabled = false;
        Continua.Player.previewAnalysis(view.trackId, view.working);
        view.waveform.draw();
    };

    const changedNow = () => {

        undoSteps.push(latest);
        showChange();
    };

    const undo = () => {

        if (!undoSteps.length) return;

        Object.assign(view.working, undoSteps.pop());
        showChange();
    };

    /**
     * Forgets the corrections made, once the track's been analysed again.
     */
    const reset = () => {

        undoSteps = [];
        latest = takeSnapshot();
        undoButton.disabled = true;
        view.isChanged = false;
        view.fromCursor = null;
        view.sectionEnd = null;
        saveButton.disabled = true;
    };

    const shiftPhrases = (bars) => {

        const count = view.working.beats.length;
        const downbeats = Continua.Downbeats.getIndexes(view.working);
        const phraseBeats = Continua.Downbeats.getPhraseBeats(view.working);
        const shift = (list) =>
            list.map(index => Continua.Downbeats.moveByBars(downbeats, index, bars))
                .filter(index => index >= 0 && index < count);

        view.working.phraseStarts = shift(view.working.phraseStarts);
        view.working.eightBarStarts = shift(view.working.eightBarStarts || []);

        // A phrase start pushed off the start comes back on at the other end of its phrase.
        if (bars > 0 && view.working.phraseStarts[0] >= phraseBeats) {
            view.working.phraseStarts.unshift(view.working.phraseStarts[0] - phraseBeats);
        }

        changedNow();
    };

    const shiftDownbeats = (beats) => {

        Continua.Downbeats.shiftAll(view.working, beats);
        changedNow();
    };

    // The first beat from the cursor on, or -1. One the cursor is on counts, give or take rounding.
    const getCursorIndex = () =>
        view.working.beats.findIndex(time => time >= view.cursor - 0.005);

    const getNearestIndex = (time) => {

        const { beats } = view.working;
        const next = beats.findIndex(beat => beat >= time);

        if (next === -1) return beats.length - 1;

        return next > 0 && time - beats[next - 1] < beats[next] - time ? next - 1 : next;
    };

    // The beat that ends the section selected, or null if it goes on to the end of the track.
    const getEndIndex = (start) => {

        if (view.sectionEnd === null) return null;

        const end = getNearestIndex(view.sectionEnd);

        return end > start ? end : null;
    };

    /**
     * Selects the section from the cursor to the beat nearest a time, or, if that's before the
     * cursor, from there to the cursor.
     */
    const selectTo = (time) => {

        const { beats } = view.working;

        if (!beats.length) return;

        const other = beats[getNearestIndex(time)];
        const cursor = beats[getNearestIndex(view.cursor)];

        view.fromCursor = null;

        if (other === cursor) {
            view.sectionEnd = null;
        }
        else {

            view.cursor = Math.min(cursor, other);
            view.sectionEnd = Math.max(cursor, other);
        }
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

            const index = getCursorIndex();

            if (index === -1) return;

            view.fromCursor = {
                shift,
                index,
                by: 0,
                before: takeSnapshot()
            };
        }

        const moves = view.fromCursor;

        moves.by += by;
        Object.assign(view.working, moves.before);
        // Copies, for those in moves.before to be left as they were.
        Object.assign(view.working, takeSnapshot());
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

    // For beats that are early or late from there on.
    const nudgeBeatsFromCursor = (seconds) =>
        shiftFromCursor(Continua.BeatCorrections.shiftFrom, seconds);

    // For beats that don't cover all of the track they should.
    const extendBeats = (isAtStart, beats) => {

        Continua.BeatCorrections.extend(view.working, isAtStart, beats);
        changedNow();
    };

    const changeSectionTempo = (analysis, start, bpm) =>
        Continua.BeatCorrections.changeTempo(analysis, start, getEndIndex(start), bpm);

    const changeTempo = (bpm) => shiftFromCursor(changeSectionTempo, bpm);

    const evenOutSection = (analysis, start, more) => {

        const end = getEndIndex(start);

        if (end !== null) Continua.BeatCorrections.evenOut(analysis, start, end, more);
    };

    // With as many beats as the tempo around the section needs, or then one more or fewer.
    const evenOut = (more) => shiftFromCursor(evenOutSection, more);

    const tempoText = h("span", { class: "continua-analysis__tempo" });
    const evenOutElement = h("span", { class: "continua-analysis__shift" });

    /**
     * Shows the tempo from the cursor, or of the section selected, and whether there's one to even
     * out.
     */
    const showSection = () => {

        const start = getCursorIndex();
        const end = getEndIndex(start);
        const tempo = start === -1
            ? null
            : Continua.BeatCorrections.getTempo(view.working, start, end);
        const text = tempo ? tempo.toFixed(2) : "–";

        if (tempoText.textContent !== text) tempoText.textContent = text;

        for (const button of evenOutElement.querySelectorAll("button")) {
            button.disabled = end === null;
        }
    };

    const shiftPoint = (key, bars) => {

        const point = view.working[key];

        if (!point) return;

        Continua.Downbeats.movePoint(
            view.working,
            key,
            Continua.Downbeats.moveByBars(
                Continua.Downbeats.getIndexes(view.working),
                point.beatIndex,
                bars));
        changedNow();
    };

    // The mix points stay on their beats as the beats move.
    const keepMixPointsOnBeats = () => {

        for (const key of ["mixIn", "mixOut"]) {

            const point = view.working[key];

            if (point) {
                point.time = Continua.Downbeats.getBeatTime(view.working, point.beatIndex);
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
    undoButton.disabled = true;

    return {
        saveButton,
        undoButton,
        tempoText,
        evenOutElement,
        reset,
        selectTo,
        showSection,
        shiftPhrases,
        shiftDownbeats,
        shiftDownbeatsFromCursor,
        shiftPhrasesFromCursor,
        shiftPoint,
        nudgeBeats,
        nudgeBeatsFromCursor,
        extendBeats,
        changeTempo,
        evenOut,
        save
    };
};
