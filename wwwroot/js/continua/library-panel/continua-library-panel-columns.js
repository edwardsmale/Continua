/**
 * The columns of the library's grid.
 */
Continua.LibraryPanelColumns = (library) => {

    "use strict";

    const { h, iconButton, showError } = Continua.Elements;
    const { formatBpm, formatTime } = Continua.Formatting;

    const getBpm = (track) => track.bpm || track.tagBpm || null;

    // Gets whether the track's tempo can be matched to the playing track's.
    const matchesPlaying = (track) => {

        const state = Continua.Player.getState();
        const tempo = state.current?.tempo;

        if (!tempo || !track.bpm || !track.canMix || track.id === state.current.trackId) {
            return false;
        }

        return [1, 2, 0.5].some(multiple => Math.abs(tempo / (track.bpm * multiple) - 1) <=
            Continua.Player.MAX_RATE_CHANGE);
    };

    const showBpm = ({ track }) => {

        const parts = [];

        if (track.bpm) {

            parts.push(h(
                "span",
                {
                    title: "Analysed: " + track.bpm.toFixed(4) + " BPM" +
                        (track.canMix ? "" : " (no mix points found)")
                },
                formatBpm(track.bpm, 2)));
        }
        else if (track.tagBpm) {
            parts.push(h(
                "span",
                {
                    class: "continua-unanalysed",
                    title: "From the file's tag, not yet analysed"
                },
                "~" + Math.round(track.tagBpm)));
        }

        if (matchesPlaying(track)) {
            parts.push(h(
                "span",
                {
                    class: "continua-match",
                    title: "Can be beat-matched with the playing track"
                }));
        }

        return parts;
    };

    // The row's place in its playlist can change after its buttons are made, so it's read when
    // they're clicked.
    const showButtons = (row) => {

        const { track } = row;

        const buttons = [
            iconButton("play", "Play now", () => Continua.Player.playNow(track.id)),
            iconButton(
                "mixNow",
                "Mix into the playing track as soon as possible",
                () => Continua.Player.mixNow(track.id).catch(showError)),
            iconButton("queueNext", "Play next", () => Continua.Player.playNext(track.id)),
            iconButton(
                "queueEnd",
                "Add to the end of the queue",
                () => Continua.Player.addToQueue(track.id))
        ];

        if (row.playlistIndex !== undefined) {
            buttons.push(iconButton(
                "remove",
                "Remove from this playlist",
                () => Continua.Playlists.removeTrackAt(library.source, row.playlistIndex)));
        }

        return [h("span", { class: "continua-library__buttons" }, buttons)];
    };

    // Ren takes any text with a < in it as HTML when it's copied, so it's given HTML that shows the
    // text as it is.
    const escapeText = (text) => text.includes("<")
        ? h("div", {}, h("span", {}, text)).innerHTML
        : text;

    const textColumn = (name, heading, share, minWidth) => ({
        name,
        heading,
        type: "string",
        sort: "alphabetical",
        share,
        minWidth,
        getValue: (track) => String(track[name] || ""),
        formatText: escapeText,
        show: ({ track }) => [String(track[name] || "")]
    });

    // Each has its value, which the grid sorts and filters by, and show, which gives what's in its
    // cell.  The text copied from it is its value, or what formatText gives for that.  Those with a
    // share divide between them the width that the others leave.
    const COLUMNS = [
        textColumn("title", "Title", 3, 128),
        textColumn("artist", "Artist", 2, 96),
        textColumn("album", "Album", 2, 96),
        textColumn("genre", "Genre", 1, 64),
        {
            name: "bpm",
            heading: "BPM",
            type: "number",
            minWidth: 80,
            getValue: getBpm,
            formatText: (bpm) => formatBpm(Number(bpm), 2),
            show: showBpm
        },
        {
            name: "duration",
            heading: "Time",
            type: "number",
            minWidth: 64,
            getValue: (track) => track.duration || null,
            formatText: (seconds) => formatTime(Number(seconds)),
            show: ({ track }) => [formatTime(track.duration)]
        },
        {
            name: "actions",
            heading: "Actions",
            type: "string",
            minWidth: 128,
            getValue: () => "",
            show: showButtons
        }
    ];

    return { COLUMNS, getBpm };
};
