/**
 * Carries out the transitions when they're due, and schedules the clicks.
 */
Continua.PlayerScheduler = (() => {

    "use strict";

    const { now } = Continua.PlayerAudio;

    const State = Continua.PlayerState;

    // How far ahead the transitions are scheduled.
    const SCHEDULE_AHEAD = 1.5;

    const commit = async () => {

        const outgoing = State.current;
        const transition = State.plan;
        const trackId = transition.trackId;

        transition.committed = true;

        let deck;

        try {

            deck = await Continua.PlayerDecks.loadDeck(trackId);
        }
        catch (error) {

            // The next track can't be played: it's taken out of the queue, and the playing
            // track plays on.
            State.plan = null;

            if (State.queue[0] === trackId) State.queue.shift();

            State.queueChanged();
            State.lastError = error.message;
            State.changed();

            return;
        }

        if (State.current !== outgoing || State.plan !== transition) {

            deck.dispose();
            return;
        }

        // A beatmix too late to start on the beat becomes a transition that needn't be.
        if (transition.type === "beatmix" && transition.at < now() + 0.05) {
            Object.assign(
                transition,
                Continua.PlayerPlanning.planFallback(outgoing, trackId, deck.analysis, true),
                { committed: true });
        }

        const at = Math.max(transition.at, now() + 0.05);

        // The decks take turns at each side of the mixer.
        Continua.PlayerMixer.startTransition(deck, 1 - outgoing.side, transition);

        if (transition.type === "beatmix") {
            Continua.PlayerTransitions.scheduleBeatmix(outgoing, deck, transition, at);
        }
        else if (transition.type === "echo") {
            Continua.PlayerEcho.scheduleEcho(outgoing, deck, transition, at);
        }
        else if (transition.type === "brake") {
            Continua.PlayerTransitions.scheduleBrake(outgoing, deck, transition, at);
        }
        else if (transition.type === "fade") {
            Continua.PlayerTransitions.scheduleFade(outgoing, deck, transition, at);
        }
        else {
            Continua.PlayerTransitions.scheduleSkip(outgoing, deck, transition, at);
        }

        State.incoming = deck;

        if (State.queue[0] === trackId) State.queue.shift();

        State.queueChanged();
        State.changed();
    };

    const tick = () => {

        if (State.isPaused) return;

        if (State.current && State.incoming && State.plan?.committed && now() >= State.plan.end) {

            // The transition is done: the incoming track is now the playing one.
            const outgoing = State.current;

            State.history.push(outgoing.trackId);
            State.current = State.incoming;
            State.incoming = null;
            State.plan = null;
            State.side = State.current.side;
            Continua.PlayerMixer.endTransition(outgoing.side);

            setTimeout(() => outgoing.dispose(), 500);
            State.changed();
        }

        if (State.current && !State.plan && State.queue.length && !State.queueHolders.size) {
            Continua.PlayerPlanning.planNext();
        }

        if (State.current && State.plan && !State.plan.committed &&
            State.plan.type !== "preparing" && State.plan.at - now() <= SCHEDULE_AHEAD) {

            commit();
        }

        for (const deck of [State.current, State.incoming]) {
            if (deck) Continua.PlayerClicks.scheduleClicks(deck);
        }
    };

    setInterval(tick, 100);

    return { tick };
})();
