/**
 * The DJ mixer that the player's decks go through: a level and a high-pass filter for each of its
 * two sides, which the decks take turns at, and a crossfader between them.  After those is the
 * limiter, which both sides go through, and which is only ever moved by hand.
 *
 * The player mixes by changing each deck's own gain and filter.  Those are read here as the
 * positions of the mixer's controls that would sound the same, so that they can be shown:
 *
 * - In a beatmix, the crossfader does it all.  It's of the kind that has both tracks at full in the
 *   middle, as the incoming track fades in before the outgoing one fades out.
 * - In the others, such as an echo or a fade, there can be moments with neither track at full, so
 *   the levels do it, with the crossfader in the middle.
 *
 * They can be moved by hand too.  A level or a filter moved by hand changes what the player does by
 * as much, and stays so for as long as the track plays.  The crossfader moved by hand is taken over
 * from the player, until the mix is done or the next one begins.
 *
 * It's kept in step with what shows it on the message bus: it handles continuaMoveMixerControl, and
 * notifies continuaMixerChanged.
 */
Continua.PlayerMixer = (() => {

    "use strict";

    const { now, limiter } = Continua.PlayerAudio;
    const { HIGH_PASS_OFF } = Continua.Deck;

    const State = Continua.PlayerState;

    // How quickly the sound follows a control: moved by hand, and put back by the player.
    const HAND_GLIDE = 0.01;
    const RELEASE_GLIDE = 0.15;

    // What's been set by hand: each side's level (0 to 1), and how many octaves its filter's up by;
    // and where the crossfader is (0 for the left to 1 for the right), or null if it's the
    // player's.
    const createSide = () => ({ level: 1, octaves: 0 });
    const sides = [createSide(), createSide()];
    let crossfader = null;

    // How loud a sound has to be for the limiter to turn it down, in decibels below full.
    const DEFAULT_THRESHOLD = limiter.threshold.value;
    let threshold = DEFAULT_THRESHOLD;

    const deckOn = (side) =>
        [State.current, State.incoming].find(deck => deck && deck.side === side) ?? null;

    const isBeatmixing = () => !!State.incoming && State.plan?.type === "beatmix";

    // How much of a side is heard with the crossfader at a position: all of it as far as the
    // middle, and then less, as the player's own fades go (see Continua.PlayerMixing).
    const crossfaderGain = (side, position) => {

        const distance = side === 0 ? position : 1 - position;

        return distance <= 0.5 ? 1 : Math.max(0, Math.cos((distance - 0.5) * Math.PI));
    };

    // How far through its fade (0 to 1) a track is at a gain.
    const fadeProgress = (gain) => Math.asin(Math.min(1, Math.max(0, gain))) / (Math.PI / 2);

    // Where the player has the crossfader.
    const getOwnCrossfader = () => {

        const { current, incoming } = State;
        const currentSide = current ? current.side : State.side;
        let crossed = 0;

        if (isBeatmixing()) {

            const outgoingGain = current.gain.gain.value;
            // It's read as full until the audio has caught up with its being scheduled.
            const incomingGain = now() < State.plan.at ? 0 : incoming.gain.gain.value;

            crossed = outgoingGain >= incomingGain
                ? fadeProgress(incomingGain) / 2
                : 1 - fadeProgress(outgoingGain) / 2;
        }
        else if (incoming) {
            crossed = 0.5;
        }

        return currentSide === 0 ? crossed : 1 - crossed;
    };

    // The level the player has a side at, of the level it's been set to.
    const getOwnLevel = (side) => {

        const deck = deckOn(side);

        if (!deck || !State.incoming || isBeatmixing()) return 1;
        if (deck === State.incoming && now() < State.plan.at) return 0;

        return Math.min(1, deck.gain.gain.value);
    };

    // The frequency the player has a side's filter at.
    const getOwnHighPass = (side) => deckOn(side)?.highPass.frequency.value ?? HIGH_PASS_OFF;

    /**
     * Gets the crossfader's position, from 0 (left) to 1 (right); the two sides, left and then
     * right, each with its level (0 to 1), its high-pass filter's frequency (Hz) and whether its
     * track is the current one; the limiter's threshold (dB); and whether a transition is being
     * heard.
     */
    const getControls = () => ({
        crossfader: crossfader ?? getOwnCrossfader(),
        sides: sides.map(({ level, octaves }, side) => ({
            level: level * getOwnLevel(side),
            highPass: Math.max(HIGH_PASS_OFF, getOwnHighPass(side) * 2 ** octaves),
            isCurrent: !!State.current && State.current.side === side
        })),
        limiter: threshold,
        isMixing: !!State.incoming && now() >= State.plan?.at
    });

    const getFaderGain = (side) =>
        sides[side].level * (crossfader === null ? 1 : crossfaderGain(side, crossfader));

    const applyFader = (side, glide) =>
        deckOn(side)?.fader.gain.setTargetAtTime(getFaderGain(side), now(), glide);

    const applyFilter = (side) =>
        deckOn(side)?.highPass.detune.setTargetAtTime(
            sides[side].octaves * 1200,
            now(),
            HAND_GLIDE);

    /**
     * Puts a deck, before it starts, on a side of the mixer, with that side's controls as they are.
     */
    const addDeck = (deck, side) => {

        deck.side = side;
        deck.fader.gain.value = getFaderGain(side);
        deck.highPass.detune.value = sides[side].octaves * 1200;
    };

    // Gives the crossfader back to the player.
    const releaseCrossfader = () => {

        if (crossfader === null) return;

        crossfader = null;
        applyFader(0, RELEASE_GLIDE);
        applyFader(1, RELEASE_GLIDE);
    };

    // Takes the crossfader over from the player, where it is.  The rest of a beatmix's fades are
    // cancelled, and at the same moment the crossfader's gains take their place, so that nothing's
    // heard to change.
    const takeCrossfader = () => {

        crossfader = getOwnCrossfader();

        if (!isBeatmixing()) return;

        const time = now();

        for (const deck of [State.current, State.incoming]) {

            deck.gain.gain.cancelScheduledValues(time);
            deck.gain.gain.setValueAtTime(1, time);
            deck.fader.gain.setValueAtTime(getFaderGain(deck.side), time);
        }
    };

    /**
     * Makes ready for a deck coming in on a side, before its transition's scheduled.
     */
    const startTransition = (deck, side, transition) => {

        releaseCrossfader();

        // The player's own filtering starts from where it's meant to.
        if (transition.style === "filter") sides[side].octaves = 0;

        addDeck(deck, side);
    };

    /**
     * Puts the controls of a side whose track has gone back as they were, once a transition is
     * done, or abandoned.
     */
    const endTransition = (side) => {

        sides[side] = createSide();
        releaseCrossfader();
    };

    // Moves a control by hand, or, to null, puts it back.
    const moveControl = (control, side, value) => {

        if (control === "crossfader") {

            if (value === null) {

                // The fades of a beatmix that's been taken over are gone, so it's kept.
                if (!isBeatmixing()) releaseCrossfader();

                return;
            }

            if (crossfader === null) takeCrossfader();

            crossfader = value;
            applyFader(0, HAND_GLIDE);
            applyFader(1, HAND_GLIDE);
        }
        else if (control === "level") {

            const ownLevel = getOwnLevel(side);

            // Down already, by the player, so there's nothing to turn up or down.
            if (ownLevel < 0.01) return;

            sides[side].level = value === null ? 1 : Math.min(1, value / ownLevel);
            applyFader(side, HAND_GLIDE);
        }
        else if (control === "highPass") {

            sides[side].octaves = value === null ? 0 : Math.log2(value / getOwnHighPass(side));
            applyFilter(side);
        }
        else if (control === "limiter") {

            threshold = value ?? DEFAULT_THRESHOLD;
            limiter.threshold.setTargetAtTime(threshold, now(), HAND_GLIDE);
        }
    };

    Continua.Requests.continuaMoveMixerControl.handle(moveControl);

    // Says when the controls have moved, every frame while they're moving.
    let lastControls = "";

    const frame = () => {

        const controls = getControls();
        const text = JSON.stringify(controls);

        if (text !== lastControls) {

            lastControls = text;
            Continua.Events.continuaMixerChanged.notify(controls);
        }

        requestAnimationFrame(frame);
    };

    requestAnimationFrame(frame);

    return {
        getControls,
        addDeck,
        releaseCrossfader,
        startTransition,
        endTransition
    };
})();
