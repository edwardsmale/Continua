/**
 * Playing the Analysis window's track, with its clicks.
 */
Continua.AnalysisWindowPlayback = (view) => {

    "use strict";

    const { h, iconButton, showPlayOrPause } = Continua.Elements;

    const isThisTrackPlaying = () => Continua.Player.getState().current?.trackId === view.trackId;

    const playFrom = (time) => {

        // Nothing follows it automatically meanwhile: the player stops at its end.
        Continua.Player.holdQueue("analysis", true);

        if (isThisTrackPlaying()) {

            Continua.Player.seek(time);

            // Asked to play, it does, even if it was paused.
            if (!Continua.Player.getState().isPlaying) Continua.Player.togglePause();
        }
        else {
            Continua.Player.playNow(view.trackId, time);
        }
    };

    // Pauses this track, or plays it on from where it was paused, or, if it's not in the player,
    // from the cursor.
    const playPauseButton = iconButton(
        "play",
        "Play",
        () => {

            if (isThisTrackPlaying()) {
                Continua.Player.togglePause();
            }
            else {
                playFrom(view.cursor);
            }
        },
        "continua-icon-button--filled");

    const updatePlayPauseButton = () => showPlayOrPause(
        playPauseButton,
        isThisTrackPlaying() && Continua.Player.getState().isPlaying);

    updatePlayPauseButton();
    Continua.Events.continuaPlayerChanged.handle(updatePlayPauseButton);

    const clicksBox = h(
        "input",
        {
            type: "checkbox",
            checked: Continua.Player.getState().isClicking,
            onChange: () => Continua.Player.setIsClicking(clicksBox.checked)
        });

    // It can be changed from the player's menu too.
    Continua.Events.continuaPlayerChanged.handle(() => {
        clicksBox.checked = Continua.Player.getState().isClicking;
    });

    return {
        isThisTrackPlaying,
        playFrom,
        playPauseButton,
        clicksBox
    };
};
