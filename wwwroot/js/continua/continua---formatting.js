/**
 * Times, tempos, tracks and transitions as text.
 */
Continua.Formatting = (() => {

    "use strict";

    const formatTime = (seconds) => {

        if (seconds === null || seconds === undefined || !isFinite(seconds)) return "";

        seconds = Math.max(0, seconds);

        const minutes = Math.floor(seconds / 60);
        const remainder = Math.floor(seconds % 60);

        return minutes + ":" + String(remainder).padStart(2, "0");
    };

    const formatBpm = (bpm, places) => bpm ? bpm.toFixed(places ?? 2) : "";

    const trackLabel = (track) => track ? (track.title || "Untitled") + (track.artist ? " · " + track.artist : "") : "";

    const TRANSITION_NAMES = {
        beatmix: "Beat-matched mix",
        echo: "Echo out",
        brake: "Brake",
        fade: "Fade",
        skip: "Crossfade",
        preparing: "Preparing the mix…"
    };

    return {
        formatTime,
        formatBpm,
        trackLabel,
        TRANSITION_NAMES
    };
})();
