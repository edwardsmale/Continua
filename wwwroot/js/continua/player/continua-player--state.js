/**
 * The player's state, which its parts share.
 */
Continua.PlayerState = (() => {

    "use strict";

    const state = {

        // The decks: the playing track's, and during a mix, the incoming one's.
        current: null,
        incoming: null,
        // The side of the mixer (see a deck's) that the playing track is on, or the last one was.
        side: 0,
        // The next transition, until it's done: { type, trackId, at, ... }.  Once scheduled on the
        // audio clock, it's committed and can't be changed.
        plan: null,
        planning: null,

        queue: [],
        history: [],

        isPaused: false,
        volume: 0.8,
        autoMix: true,
        // What holds the queue for now (such as "tests" while test cases are listened to): while
        // anything does, the player moves on to nothing by itself, mixing or otherwise, but stops
        // at the end of the track.
        queueHolders: new Set(),

        returnToOwnTempo: true,
        // Whether to click on the playing tracks' beats, with different clicks for downbeats and
        // phrase starts.
        isClicking: false,

        lastError: null
    };

    state.changed = () => Continua.Events.continuaPlayerChanged.notify();

    state.queueChanged = () => {

        Continua.Store.setSetting("queue", state.queue);
        Continua.Events.continuaQueueChanged.notify();

        // A transition not yet scheduled is planned again, for the new next track.
        if (state.plan && !state.plan.committed && !state.plan.isAsap) state.plan = null;
    };

    return state;
})();
