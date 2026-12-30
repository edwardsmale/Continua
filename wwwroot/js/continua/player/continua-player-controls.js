/**
 * The player's controls: pausing, seeking, the volume and the switches.
 */
Continua.PlayerControls = (() => {

    "use strict";

    const { context, master, now } = Continua.PlayerAudio;

    const State = Continua.PlayerState;

    const togglePause = async () => {

        if (!State.current) {

            if (State.queue.length) {

                const trackId = State.queue.shift();

                State.queueChanged();
                await Continua.PlayerDecks.playNow(trackId);
            }

            return;
        }

        if (State.isPaused) {

            State.isPaused = false;
            await context.resume();
        }
        else {

            State.isPaused = true;
            await context.suspend();
        }

        State.changed();
    };

    /**
     * Gets where, in a track, the bar a position is in starts and ends, from its beats, or null
     * if it has none; before the first downbeat, the first bar is taken to stretch back.
     */
    const barAround = (analysis, position) => {

        const beats = analysis?.beats;

        if (!beats || beats.length < 8) return null;

        const downbeats = Continua.PlayerPlanning.downbeatTimes(analysis);

        if (downbeats.length < 2) return null;

        let bar = 0;

        while (bar + 1 < downbeats.length && downbeats[bar + 1] <= position) {
            bar++;
        }

        // The last bar's end is a bar on from its start.
        const start = downbeats[bar];
        const end = downbeats[bar + 1] ?? start + (start - downbeats[bar - 1]);

        return { start, end };
    };

    /**
     * Goes to a position (seconds) in the playing track, abandoning any transition not yet
     * finished.  With keepBeat, it goes instead to the bar nearest the position, as far into it as
     * the track has got into the bar it's in, so that the beat goes on as before.
     */
    const seek = async (position, { keepBeat = false } = {}) => {

        if (!State.current) return;

        const deck = State.current;
        const when = now() + 0.02;

        // The rate to play at: as it was before any transition under way (a brake slows the track
        // almost to a stop).
        const rate = deck.rateAt(State.plan?.committed ? Math.min(now(), State.plan.at) : now());

        if (keepBeat) {

            const playingBar = barAround(deck.analysis, deck.positionAt(when));
            const targetBar = barAround(deck.analysis, position);

            if (playingBar && targetBar) {

                const fraction = (deck.positionAt(when) - playingBar.start) /
                    (playingBar.end - playingBar.start);
                const barLength = targetBar.end - targetBar.start;

                // The nearer of the bar the position is in and the one after it.
                const barStart = position - targetBar.start > barLength / 2
                    ? targetBar.end
                    : targetBar.start;
                const nextBar = barAround(deck.analysis, barStart + barLength / 2);

                position = barStart +
                    Math.max(0, Math.min(1, fraction)) * (nextBar.end - nextBar.start);
            }
        }

        if (State.incoming) {

            const { side } = State.incoming;

            State.incoming.dispose();
            State.incoming = null;
            Continua.PlayerMixer.endTransition(side);

            // The track it was mixing into goes back to the front of the queue.
            if (State.plan?.trackId) {

                State.queue.unshift(State.plan.trackId);
                State.queueChanged();
            }
        }

        State.plan = null;

        const gain = deck.gain.gain;
        const eq = deck.eq.gain;
        const highPass = deck.highPass.frequency;

        gain.cancelScheduledValues(0);
        gain.setValueAtTime(1, 0);
        eq.cancelScheduledValues(0);
        eq.setValueAtTime(0, 0);
        highPass.cancelScheduledValues(0);
        highPass.setValueAtTime(Continua.Deck.HIGH_PASS_OFF, 0);

        const old = deck.source;

        deck.source = null;

        if (old) {

            old.onended = null;
            old.stop(when);
        }

        deck.start(when, Math.max(0, Math.min(deck.duration - 0.1, position)), rate);
        State.changed();
    };

    const setVolume = (value) => {

        State.volume = Math.max(0, Math.min(1, value));
        master.gain.setTargetAtTime(State.volume * State.volume, now(), 0.02);
        Continua.Store.setSetting("volume", State.volume);
        State.changed();
    };

    const setAutoMix = (value) => {

        State.autoMix = !!value;
        Continua.Store.setSetting("autoMix", State.autoMix);

        if (State.plan && !State.plan.committed && !State.plan.isAsap) State.plan = null;

        State.changed();
    };

    /**
     * Holds the queue (or lets it go again, with false) for a holder: while held, the player
     * moves on to the next track neither by mixing nor at the end of the track, but stops.
     * Mixing a track in now still works.
     */
    const holdQueue = (holder, value) => {

        if (value) {
            State.queueHolders.add(holder);
        }
        else {
            State.queueHolders.delete(holder);
        }

        if (State.queueHolders.size && State.plan && !State.plan.committed && !State.plan.isAsap) {
            State.plan = null;
        }

        State.changed();
    };

    const setReturnToOwnTempo = (value) => {

        State.returnToOwnTempo = !!value;
        Continua.Store.setSetting("returnToOwnTempo", State.returnToOwnTempo);
        State.changed();
    };

    return {
        togglePause,
        seek,
        setVolume,
        setAutoMix,
        holdQueue,
        setReturnToOwnTempo
    };
})();
