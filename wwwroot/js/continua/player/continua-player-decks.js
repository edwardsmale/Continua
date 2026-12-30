/**
 * The decks: starting tracks, and what happens when they end.
 */
Continua.PlayerDecks = (() => {

    "use strict";

    const { context, now } = Continua.PlayerAudio;

    const State = Continua.PlayerState;

    // The audio must be allowed to play by a click before the first track.
    const resume = async () => {

        if (context.state === "suspended" && !State.isPaused) await context.resume();
    };

    const loadDeck = async (trackId) => {

        const buffer = await Continua.Decoder.decode(trackId);
        let analysis = await Continua.Analyser.getAnalysis(trackId);

        // Analysed now if it hasn't been, but not waited for: it's needed only for mixing, by
        // when it'll be done.
        if (!analysis) {

            Continua.AnalysisQueue.ensure(trackId).then(result => {

                if (State.current?.trackId === trackId && !State.current.analysis) {
                    State.current.analysis = result;
                }

                if (State.incoming?.trackId === trackId && !State.incoming.analysis) {
                    State.incoming.analysis = result;
                }

                State.changed();
            }).catch(() => { });
        }

        return Continua.Deck.create(trackId, buffer, analysis);
    };

    /**
     * Ends whatever is playing, quickly, without a transition.
     */
    const stopAll = (fadeTime) => {

        const end = now() + (fadeTime || 0.05);

        for (const deck of [State.current, State.incoming]) {

            if (!deck) continue;

            deck.gain.gain.cancelScheduledValues(now());
            deck.gain.gain.setValueAtTime(deck.gain.gain.value, now());
            deck.gain.gain.linearRampToValueAtTime(0, end);
            deck.stop(end + 0.02);

            setTimeout(() => deck.dispose(), (fadeTime || 0.05) * 1000 + 200);
        }

        State.current = null;
        State.incoming = null;
        State.plan = null;
    };

    /**
     * Plays the track now, from the start (or the offset), ending whatever is playing.
     */
    const playNow = async (trackId, offset) => {

        State.lastError = null;

        try {

            await resume();

            if (State.isPaused) await Continua.PlayerControls.togglePause();

            const deck = await loadDeck(trackId);

            if (State.current) State.history.push(State.current.trackId);

            stopAll(0.25);

            Continua.PlayerMixer.releaseCrossfader();
            Continua.PlayerMixer.addDeck(deck, State.side);
            deck.start(now() + 0.05, offset || 0, 1);
            State.current = deck;
        }
        catch (error) {

            State.lastError = error.message;
            Ren.PopupErrorMessage(
                "Continua couldn't play the track.\n\n" + Ren.HtmlUtils.escapeHtml(error.message),
                { title: "Not played" });
        }

        State.changed();
    };

    /**
     * Called when a deck's track stops, by being stopped or by reaching its end.
     */
    const deckEnded = (deck) => {

        if (deck !== State.current) return;

        // Mid-transition, the incoming track carries on.
        if (State.incoming) return;

        State.history.push(deck.trackId);
        State.current = null;
        State.plan = null;
        deck.dispose();

        // The next track, if there is one but there wasn't time to plan a transition to it, and
        // the queue isn't held.
        if (State.queue.length && !State.queueHolders.size) {

            const trackId = State.queue.shift();

            State.queueChanged();
            playNow(trackId);
        }

        State.changed();
    };

    return {
        deckEnded,
        resume,
        loadDeck,
        stopAll,
        playNow
    };
})();
