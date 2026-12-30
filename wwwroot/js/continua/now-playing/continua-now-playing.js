/**
 * The player, across the top of the page: the playing track, its buttons (previous, play/pause,
 * next, mix in the next track now), its waveforms, the volume, and the switches for auto-mixing.
 * Its parts are in the files beside this.
 */
Continua.NowPlaying = () => {

    "use strict";

    const { h, icon, iconButton, showError } = Continua.Elements;

    const nowPlaying = {};

    nowPlaying.controls = Continua.NowPlayingControls();
    nowPlaying.darkMode = Continua.NowPlayingDarkMode();
    nowPlaying.waveforms = Continua.NowPlayingWaveforms();
    nowPlaying.resizing = Continua.NowPlayingResizing(nowPlaying);

    const element = h("section", { class: "continua-now-playing", "aria-label": "Now playing" });

    Continua.WaveformStyle.load().catch(showError);

    // The name is from the logo's file, in the text's colour, for dark mode.
    const logo = h(
        "div",
        {
            class: "continua-logo",
            role: "img",
            "aria-label": "Continua",
            html: '<img class="continua-logo__rings" src="images/continua-icon.svg" alt="">' +
                '<svg class="continua-logo__name" aria-hidden="true"><use ' +
                'href="images/continua-logo.svg#continua-name"/></svg>'
        });

    element.append(
        h(
            "div",
            { class: "continua-now-playing__bar" },
            logo,
            h(
                "div",
                { class: "continua-transport" },
                iconButton("previous", "Previous", () => Continua.Player.previous()),
                nowPlaying.controls.playButton,
                iconButton("next", "Next", () => Continua.Player.next()),
                nowPlaying.controls.mixButton),
            h(
                "div",
                { class: "continua-now-playing__track" },
                nowPlaying.controls.title,
                nowPlaying.controls.subtitle,
                nowPlaying.controls.nextLine),
            h(
                "div",
                { class: "continua-now-playing__readouts" },
                nowPlaying.controls.time,
                nowPlaying.controls.tempo),
            // The space for the mixer, which is popped in over it (see Continua.Mixer).
            h("div", { class: "continua-now-playing__mixer js-continua-mixer-slot" }),
            h(
                "div",
                { class: "continua-now-playing__settings" },
                nowPlaying.controls.autoMixButton,
                iconButton(
                    "analysis",
                    "Analysis: see and hear the beats, downbeats and phrases",
                    () => {

                        const state = Continua.Player.getState();

                        if (state.current) {
                            Continua.Requests.continuaAnalysisWindow.notify(state.current.trackId);
                        }
                        else {
                            Ren.PopupErrorMessage(
                                "Play a track, or use a track's menu in the library, to see its " +
                                "analysis.",
                                { title: "Analysis" });
                        }
                    }),
                iconButton(
                    "mixer",
                    "Mixer: hide or show it",
                    () => Continua.Requests.continuaToggleMixer.notify()),
                iconButton(
                    "tests",
                    "Test cases",
                    () => Continua.Requests.continuaTestCasesWindow.notify()),
                nowPlaying.darkMode.darkModeControl,
                h("span", { class: "continua-volume-icon", html: icon("volume") }),
                nowPlaying.controls.volume)),
        h(
            "div",
            { class: "continua-waveform" },
            nowPlaying.waveforms.overview,
            nowPlaying.waveforms.overviewLines.element),
        h(
            "div",
            { class: "continua-waveform" },
            nowPlaying.waveforms.detail,
            nowPlaying.waveforms.detailLines.element),
        nowPlaying.resizing.resizeHandle);

    // Redrawn every frame while playing, and a few times a second otherwise.
    let lastText = 0;

    const frame = (timestamp) => {

        const state = Continua.Player.getState();

        if (state.isPlaying || timestamp - lastText > 500) {

            nowPlaying.waveforms.draw();

            if (timestamp - lastText > 200) {

                nowPlaying.controls.update();
                lastText = timestamp;
            }
        }

        requestAnimationFrame(frame);
    };

    requestAnimationFrame(frame);

    Continua.Events.continuaPlayerChanged.handle(() => {

        nowPlaying.controls.update();
        nowPlaying.waveforms.draw();
    });
    Continua.Events.continuaTrackAnalysed.handle(() => nowPlaying.waveforms.draw());
    Continua.Events.continuaWaveformHeightChanged.handle(() => nowPlaying.waveforms.draw());
    // The waveforms are redrawn in the new colours.
    Continua.Events.continuaDarkModeChanged.handle(() => nowPlaying.waveforms.draw());

    Ren.AddContextMenuItems(element, () => {

        const state = Continua.Player.getState();

        return [
            {
                text: "Click on the beats",
                id: "continua-clicks",
                ticked: () => state.isClicking,
                action: () => Continua.Player.setIsClicking(!state.isClicking)
            },
            {
                text: "Return to each track's own tempo after mixing",
                id: "continua-return-tempo",
                ticked: () => state.returnToOwnTempo,
                action: () => Continua.Player.setReturnToOwnTempo(!state.returnToOwnTempo)
            }
        ];
    });

    nowPlaying.controls.update();

    return { element };
};

Continua.Visualisations.register(
    "ContinuaNowPlaying",
    "ren-continua-now-playing",
    Continua.NowPlaying);
