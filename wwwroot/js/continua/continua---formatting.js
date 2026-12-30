/**
 * Times, tempos, tracks and transitions as text.
 */
Continua.Formatting = (() => {

    "use strict";

    const formatTime = (seconds) => {

        if (seconds === null || seconds === undefined || !isFinite(seconds)) return "";

        // Before the track's start.
        if (seconds < 0) return "-" + formatTime(-seconds);

        const minutes = Math.floor(seconds / 60);
        const remainder = Math.floor(seconds % 60);

        return minutes + ":" + String(remainder).padStart(2, "0");
    };

    const formatBpm = (bpm, places) => bpm ? bpm.toFixed(places ?? 2) : "";

    const trackLabel = (track) => track
        ? (track.title || "Untitled") + (track.artist ? " · " + track.artist : "")
        : "";

    const TRANSITION_NAMES = {
        beatmix: "Beat-matched mix",
        echo: "Echo out",
        brake: "Brake",
        fade: "Fade",
        skip: "Crossfade",
        preparing: "Preparing the mix…"
    };

    // The styles of a beat-matched mix (see Continua.PlayerMixStyles).
    const MIX_STYLES = {
        blend: {
            name: "Crossfade mix",
            description: "Beat-matched: the next track fades in, and the bass swaps half way"
        },
        filter: {
            name: "Filter mix",
            description: "Beat-matched: the next track comes in through a high-pass filter, " +
                "which then drops"
        },
        stabs: {
            name: "Stabs mix",
            description: "Beat-matched: only the next track's stabs are heard at first, and then " +
                "all of it"
        },
        cuts: {
            name: "Cutting mix",
            description: "Beat-matched: hard cuts back and forth between the two tracks"
        }
    };

    /**
     * Gets a planned transition's name, with a beat-matched mix's style and length, such as "Filter
     * mix, 32 bars".
     */
    const transitionName = (plan) => plan.type === "beatmix"
        ? MIX_STYLES[plan.style].name + ", " + plan.beats / 4 + " bars"
        : TRANSITION_NAMES[plan.type] || plan.type;

    /**
     * Gets what happens in a planned beat-matched mix, for its tooltip, or "" for any other
     * transition.
     */
    const transitionDescription = (plan) => plan?.type === "beatmix"
        ? MIX_STYLES[plan.style].description
        : "";

    return {
        formatTime,
        formatBpm,
        trackLabel,
        TRANSITION_NAMES,
        transitionName,
        transitionDescription
    };
})();
