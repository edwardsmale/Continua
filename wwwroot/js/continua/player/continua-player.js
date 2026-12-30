/**
 * Plays the tracks, through the Web Audio API, and goes from one to the next in the queue, beat
 * matched where it can.  This is what the rest of Continua uses; its parts are in the files beside
 * this, and its state is Continua.PlayerState.
 *
 * Each playing track is a deck (see Continua.Deck): its decoded audio, played from an offset at a
 * rate (which changes its tempo and pitch together, as a record deck does), through a low-shelf EQ
 * (for the bass swap), a high-pass filter and a gain.
 *
 * A transition from the playing track (A) to the next (B) is one of:
 *
 * - beatmix: B starts on A's mix-out (a phrase start near A's end) from its own mix-in (a phrase
 * start near its start), at the rate that makes its tempo A's, faded in over the first half of the
 * mix while A plays on; half way, on a bar line, the bass swaps (A's low end is cut, B's let in),
 * and A fades out over the second half.  B then drifts back to its own tempo over 32 beats.  It's
 * longer where both tracks' phrases are regular, and shorter where they aren't (see
 * Continua.PlayerMixLengths), and a long one may go between them in other ways (see
 * Continua.PlayerMixStyles).  Their tempos must be within MAX_RATE_CHANGE of each other (or of half
 * or double).
 * - echo: A is cut on a downbeat, its last beat echoing out in time, under a rising noise sweep,
 * and B comes in two beats later.
 * - brake: A slows to a stop, as a record does when the deck's turned off, and B starts.
 * - fade: A fades out at its end, as B starts.  For a track without a beat.
 * - skip: A quick crossfade, for the Next button.
 *
 * Mixing is opportunistic: a beatmix where the tracks allow it, and otherwise an echo or a brake
 * (or a fade).
 */
Continua.Player = (() => {

    "use strict";

    const { context, master, now } = Continua.PlayerAudio;
    const { canBeatmix, MAX_RATE_CHANGE } = Continua.PlayerTempo;

    const State = Continua.PlayerState;

    const getContext = () => context;

    const describeDeck = (deck) => deck && {
        trackId: deck.trackId,
        position: Math.max(0, deck.positionAt(now())),
        duration: deck.duration,
        rate: deck.rateAt(now()),
        tempo: deck.tempoAt(now()),
        analysis: Continua.PlayerClicks.shownAnalysis(deck)
    };

    const getState = () => ({
        current: describeDeck(State.current),
        incoming: describeDeck(State.incoming),
        isPlaying: !!State.current && !State.isPaused,
        isPaused: State.isPaused,
        plan: State.plan && {
            type: State.plan.type,
            trackId: State.plan.trackId,
            beats: State.plan.beats,
            style: State.plan.style,
            at: State.plan.at,
            end: State.plan.end,
            committed: !!State.plan.committed,
            inSeconds: State.plan.at - now()
        },
        queue: State.queue.slice(),
        volume: State.volume,
        autoMix: State.autoMix,
        isQueueHeld: State.queueHolders.size > 0,
        returnToOwnTempo: State.returnToOwnTempo,
        isClicking: State.isClicking,
        error: State.lastError
    });

    const load = async () => {

        State.volume = await Continua.Store.getSetting("volume", 0.8);
        State.autoMix = await Continua.Store.getSetting("autoMix", true);
        State.returnToOwnTempo = await Continua.Store.getSetting("returnToOwnTempo", true);
        State.queue = await Continua.Store.getSetting("queue", []);
        master.gain.value = State.volume * State.volume;

        Continua.Events.continuaQueueChanged.notify();
        State.changed();
    };

    return {
        MAX_RATE_CHANGE,
        load,
        getContext,
        getState,
        playNow: Continua.PlayerDecks.playNow,
        playAll: Continua.PlayerQueue.playAll,
        addToQueue: Continua.PlayerQueue.addToQueue,
        insertInQueue: Continua.PlayerQueue.insertInQueue,
        playNext: Continua.PlayerQueue.playNext,
        removeFromQueue: Continua.PlayerQueue.removeFromQueue,
        moveInQueue: Continua.PlayerQueue.moveInQueue,
        clearQueue: Continua.PlayerQueue.clearQueue,
        shuffleQueue: Continua.PlayerQueue.shuffleQueue,
        shuffleForMixing: Continua.PlayerShuffle.shuffleForMixing,
        mixNow: Continua.PlayerSkipping.mixNow,
        next: Continua.PlayerSkipping.next,
        previous: Continua.PlayerSkipping.previous,
        togglePause: Continua.PlayerControls.togglePause,
        seek: Continua.PlayerControls.seek,
        setVolume: Continua.PlayerControls.setVolume,
        setAutoMix: Continua.PlayerControls.setAutoMix,
        holdQueue: Continua.PlayerControls.holdQueue,
        setReturnToOwnTempo: Continua.PlayerControls.setReturnToOwnTempo,
        setIsClicking: Continua.PlayerClicks.setIsClicking,
        previewAnalysis: Continua.PlayerClicks.previewAnalysis,
        useSavedAnalysis: Continua.PlayerClicks.useSavedAnalysis,
        canBeatmix,
        now
    };
})();
