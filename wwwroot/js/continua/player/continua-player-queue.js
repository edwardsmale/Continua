/**
 * The queue: the tracks to play next.
 */
Continua.PlayerQueue = (() => {

    "use strict";

    const State = Continua.PlayerState;

    const addToQueue = (trackIds) => {

        trackIds = [].concat(trackIds);

        if (!State.current && State.queue.length === 0 && trackIds.length) {

            Continua.PlayerDecks.playNow(trackIds[0]);
            trackIds = trackIds.slice(1);
        }

        State.queue = State.queue.concat(trackIds);
        State.queueChanged();
        trackIds.forEach(id => Continua.AnalysisQueue.ensure(id).catch(() => { }));
    };

    const playNext = (trackIds) => {

        trackIds = [].concat(trackIds);

        if (!State.current && State.queue.length === 0 && trackIds.length) {

            Continua.PlayerDecks.playNow(trackIds[0]);
            trackIds = trackIds.slice(1);
        }

        State.queue = trackIds.concat(State.queue);
        State.queueChanged();
        trackIds.forEach(id => Continua.AnalysisQueue.ensure(id).catch(() => { }));
    };

    /**
     * Puts a track in the queue before the one at an index, or plays it if there's nothing playing
     * or queued.
     */
    const insertInQueue = (trackId, index) => {

        if (!State.current && State.queue.length === 0) {

            addToQueue(trackId);
            return;
        }

        State.queue.splice(index, 0, trackId);
        State.queueChanged();
        Continua.AnalysisQueue.ensure(trackId).catch(() => { });
    };

    const removeFromQueue = (index) => {

        State.queue.splice(index, 1);
        State.queueChanged();
    };

    const moveInQueue = (from, to) => {

        const [trackId] = State.queue.splice(from, 1);

        State.queue.splice(to, 0, trackId);
        State.queueChanged();
    };

    const clearQueue = () => {

        State.queue = [];
        State.queueChanged();
    };

    /**
     * Replaces the queue with the tracks, and plays the first (as for playing a playlist).
     */
    const playAll = (trackIds) => {

        State.queue = trackIds.slice(1);
        State.queueChanged();

        if (trackIds.length) Continua.PlayerDecks.playNow(trackIds[0]);
    };

    const shuffleQueue = () => {

        for (let i = State.queue.length - 1; i > 0; i--) {

            const j = Math.floor(Math.random() * (i + 1));

            [State.queue[i], State.queue[j]] = [State.queue[j], State.queue[i]];
        }

        State.queueChanged();
    };

    /**
     * Puts other tracks in the place of some, given a map of the one's id to the other's.
     */
    const replaceTracks = (newIds) => {

        if (!State.queue.some(trackId => newIds.has(trackId))) return;

        State.queue = State.queue.map(trackId => newIds.get(trackId) || trackId);
        State.queueChanged();
    };

    return {
        addToQueue,
        playNext,
        insertInQueue,
        removeFromQueue,
        moveInQueue,
        clearQueue,
        playAll,
        shuffleQueue,
        replaceTracks
    };
})();
