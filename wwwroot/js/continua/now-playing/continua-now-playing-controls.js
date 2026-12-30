/**
 * The player's buttons and readouts, and keeping them up to date.
 */
Continua.NowPlayingControls = () => {

    "use strict";

    const { h, iconButton, showError, showPlayOrPause, textButton } = Continua.Elements;
    const { formatBpm, formatTime, trackLabel, transitionDescription, transitionName } =
        Continua.Formatting;

    const playButton = iconButton(
        "play",
        "Play",
        () => Continua.Player.togglePause(),
        "continua-icon-button--filled continua-icon-button--large");
    const mixButton = iconButton("mixNow", "Mix in the next track now", () => {

        const queue = Continua.Player.getState().queue;

        if (queue.length) Continua.Player.mixNow(queue[0]).catch(showError);
    });

    const title = h("div", { class: "continua-now-playing__title" });
    const subtitle = h("div", { class: "continua-now-playing__subtitle" });
    const nextLine = h("div", { class: "continua-now-playing__next" });
    const time = h("div", { class: "continua-now-playing__time" });
    const tempo = h(
        "div",
        {
            class: "continua-now-playing__tempo",
            title: "The tempo it's playing at"
        });

    const autoMixButton = textButton(
        "Auto-mix",
        () => Continua.Player.setAutoMix(!Continua.Player.getState().autoMix),
        "continua-toggle",
        "Beat-match each track into the next where they can be mixed");

    const volume = h(
        "input",
        {
            type: "range",
            min: "0",
            max: "1",
            step: "0.01",
            class: "continua-volume",
            title: "Volume",
            "aria-label": "Volume",
            onInput: () => Continua.Player.setVolume(+volume.value)
        });

    const update = () => {

        const state = Continua.Player.getState();
        const track = state.current && Continua.Library.getTrack(state.current.trackId);
        const nextTrack = state.queue.length ? Continua.Library.getTrack(state.queue[0]) : null;

        showPlayOrPause(playButton, state.isPlaying);

        mixButton.disabled = !state.current || !state.queue.length || !!state.plan?.committed;

        title.textContent = track ? track.title || "Untitled" : "Nothing playing";
        subtitle.textContent = track
            ? [track.artist, track.album].filter(Boolean).join(" · ")
            : "Choose a track from the library, or add a folder of music.";

        const plan = state.plan;

        nextLine.title = transitionDescription(plan);

        if (plan && plan.trackId) {

            const planTrack = Continua.Library.getTrack(plan.trackId);
            const when = plan.committed
                ? "now"
                : plan.inSeconds < 3600
                ? "in " + formatTime(plan.inSeconds)
                : "";

            nextLine.textContent = transitionName(plan) + " into " + trackLabel(planTrack) +
                (when ? " " + when : "");
        }
        else {
            nextLine.textContent = nextTrack ? "Next: " + trackLabel(nextTrack) : "";
        }

        if (state.current) {

            time.textContent = formatTime(state.current.position) + " / " +
                formatTime(state.current.duration);

            const change = (state.current.rate - 1) * 100;

            tempo.textContent = state.current.tempo
                ? formatBpm(state.current.tempo, 2) + " BPM" + (Math.abs(change) >= 0.05
                    ? " (" + (change > 0 ? "+" : "") + change.toFixed(1) + "%)"
                    : "")
                : "";
        }
        else {

            time.textContent = "";
            tempo.textContent = "";
        }

        // Shown off while the queue is held (as while test cases are listened to), the setting
        // kept.
        const isAutoMixOn = state.autoMix && !state.isQueueHeld;

        autoMixButton.classList.toggle("continua-toggle--on", isAutoMixOn);
        autoMixButton.setAttribute("aria-pressed", isAutoMixOn ? "true" : "false");
        autoMixButton.disabled = state.isQueueHeld;
        autoMixButton.title = state.isQueueHeld
            ? "While you listen in the Analysis or Test cases window, the player stops at the " +
                "end of the track (until the window is closed)"
            : "Beat-match each track into the next where they can be mixed";

        if (document.activeElement !== volume) volume.value = state.volume;
    };

    return {
        playButton,
        mixButton,
        title,
        subtitle,
        nextLine,
        time,
        tempo,
        autoMixButton,
        volume,
        update
    };
};
