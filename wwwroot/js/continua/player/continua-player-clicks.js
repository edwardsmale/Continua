/**
 * Clicks on the playing tracks' beats, to hear their analyses.
 */
Continua.PlayerClicks = (() => {

    "use strict";

    const { context, master, now, SAMPLE_RATE } = Continua.PlayerAudio;

    const State = Continua.PlayerState;

    // How far ahead the clicks are scheduled.
    const CLICK_LOOKAHEAD = 0.6;

    let clickBuffers = null;

    const makeClick = (frequency, length, level) => {

        const buffer = context.createBuffer(1, Math.ceil(SAMPLE_RATE * length), SAMPLE_RATE);
        const data = buffer.getChannelData(0);

        for (let i = 0; i < data.length; i++) {

            const t = i / SAMPLE_RATE;

            data[i] = level * Math.sin(2 * Math.PI * frequency * t) * Math.exp(-t / (length / 4));
        }

        return buffer;
    };

    // Analyses being corrected in the analysis window, by track: their clicks, and the player's
    // waveform, follow the corrections before they're saved.
    const previews = new Map();

    // The analysis a deck's clicks and waveform show: the one being corrected, if it is.
    const shownAnalysis = (deck) => previews.get(deck.trackId) || deck.analysis;

    const scheduleClicks = (deck) => {

        const analysis = shownAnalysis(deck);

        if (!analysis?.beats?.length || !State.isClicking) return;

        clickBuffers ??= {
            beat: makeClick(1200, 0.03, 0.5),
            downbeat: makeClick(1800, 0.05, 0.7),
            phrase: makeClick(2600, 0.12, 0.9)
        };

        const horizon = now() + CLICK_LOOKAHEAD;
        const phraseStarts = new Set(analysis.phraseStarts);
        const downbeats = new Set(Continua.Downbeats.getIndexes(analysis));

        let index = Math.max(
            deck.clickedUpTo + 1,
            deck.beatIndexAtPosition(deck.positionAt(now()), analysis.beats));

        for (; index < analysis.beats.length; index++) {

            const when = deck.timeAtPosition(analysis.beats[index]);

            if (when > horizon) break;

            deck.clickedUpTo = index;

            if (when < now() || when >= deck.stopTime) continue;

            const buffer = phraseStarts.has(index) ? clickBuffers.phrase
                : downbeats.has(index) ? clickBuffers.downbeat
                    : clickBuffers.beat;

            const source = context.createBufferSource();

            source.buffer = buffer;
            source.connect(master);
            source.start(when);

            deck.clickSources = (deck.clickSources || []).filter(item => item.when > now());
            deck.clickSources.push({ source, when });
        }
    };

    // Clicks are scheduled afresh from the playing position, those already scheduled stopped.
    const rescheduleClicks = () => {

        for (const deck of [State.current, State.incoming]) {

            if (!deck) continue;

            for (const item of deck.clickSources || []) {
                if (item.when > now()) item.source.stop();
            }

            deck.clickSources = [];

            const analysis = shownAnalysis(deck);

            if (analysis) {

                deck.clickedUpTo =
                    deck.beatIndexAtPosition(deck.positionAt(now()), analysis.beats) - 1;
            }
        }
    };

    /**
     * Has a track's clicks and waveform show an analysis being corrected, before it's saved, or
     * (with null) its own again.
     */
    const previewAnalysis = (trackId, analysis) => {

        if (analysis) {
            previews.set(trackId, analysis);
        }
        else {
            previews.delete(trackId);
        }

        rescheduleClicks();
        State.changed();
    };

    /**
     * Has the decks playing a track use its analysis as just saved, corrected, for their mixes too.
     */
    const useSavedAnalysis = (trackId, analysis) => {

        for (const deck of [State.current, State.incoming]) {
            if (deck?.trackId === trackId) deck.analysis = analysis;
        }

        rescheduleClicks();
        State.changed();
    };

    // A track playing that's analysed again uses its new analysis at once, not the one it was
    // loaded with.
    Continua.Events.continuaTrackAnalysed.handle((trackId) => {

        const analysis = Continua.Analyser.getCachedAnalysis(trackId);

        if (analysis && [State.current, State.incoming].some(deck => deck?.trackId === trackId &&
            deck.analysis !== analysis)) {

            useSavedAnalysis(trackId, analysis);
        }
    });

    const setIsClicking = (value) => {

        State.isClicking = !!value;
        rescheduleClicks();

        State.changed();
    };

    return {
        shownAnalysis,
        scheduleClicks,
        previewAnalysis,
        useSavedAnalysis,
        setIsClicking
    };
})();
