/**
 * Going to another track before the playing one ends.
 */
Continua.PlayerSkipping = (() => {

    "use strict";

    const { now } = Continua.PlayerAudio;

    const State = Continua.PlayerState;

    /**
     * Mixes the track in as soon as it can: on the playing track's next phrase start, beat
     * matched if they match, and otherwise with an echo or a brake on its next downbeat.
     */
    const mixNow = async (trackId) => {

        if (!State.current) return Continua.PlayerDecks.playNow(trackId);

        await Continua.PlayerDecks.resume();

        if (State.plan?.committed) {

            Ren.PopupErrorMessage(
                "A mix is already under way.  Try again once it's finished.",
                { title: "Mixing" });
            return;
        }

        // Next in the queue, so that the mix leads into it.
        const index = State.queue.indexOf(trackId);

        if (index !== 0) {

            if (index > 0) State.queue.splice(index, 1);

            State.queue.unshift(trackId);
            Continua.Store.setSetting("queue", State.queue);
            Continua.Events.continuaQueueChanged.notify();
        }

        const deck = State.current;

        State.plan = { type: "preparing", trackId, at: Infinity, isAsap: true };
        State.changed();

        try {

            deck.analysis ??= await Continua.AnalysisQueue.ensure(deck.trackId).catch(() => null);

            const incomingAnalysis = await Continua.AnalysisQueue.ensure(trackId).catch(() => null);

            await Continua.Decoder.decode(trackId);

            if (State.current !== deck) return;

            State.plan = Continua.PlayerPlanning.planTransition(
                deck,
                trackId,
                incomingAnalysis,
                true);
        }
        catch (error) {

            State.plan = null;
            State.lastError = error.message;
        }

        State.changed();
    };

    /**
     * Goes on to the next track at once, with a quick crossfade.
     */
    const next = async () => {

        if (State.queue.length === 0) {

            if (State.current) State.history.push(State.current.trackId);

            Continua.PlayerDecks.stopAll(0.5);
            State.changed();

            return;
        }

        if (!State.current) {
            return Continua.PlayerDecks.playNow(State.queue.shift()).then(State.queueChanged);
        }

        if (State.plan?.committed) return;

        await Continua.PlayerDecks.resume();

        const trackId = State.queue[0];

        State.plan = { type: "preparing", trackId, at: Infinity, isAsap: true };

        try {

            await Continua.Decoder.decode(trackId);
        }
        catch (error) {

            State.plan = null;
            State.queue.shift();
            State.queueChanged();
            Ren.PopupErrorMessage(Ren.HtmlUtils.escapeHtml(error.message), { title: "Not played" });

            return;
        }

        State.plan = { type: "skip", trackId, at: now() + 0.1, offset: 0, isAsap: true };
        State.changed();
    };

    /**
     * Goes back to the start of the track, or, near its start, to the track before.
     */
    const previous = () => {

        if (State.current && State.current.positionAt(now()) > 5) {
            return Continua.PlayerControls.seek(0);
        }

        const trackId = State.history.pop();

        if (!trackId) return State.current ? Continua.PlayerControls.seek(0) : null;

        if (State.current) {

            State.queue.unshift(State.current.trackId);
            State.queueChanged();
        }

        const before = State.history.slice();

        return Continua.PlayerDecks.playNow(trackId).then(() => { State.history = before; });
    };

    return { mixNow, next, previous };
})();
