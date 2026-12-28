/**
 * The library's list of tracks.
 */
Continua.LibraryPanelList = (library) => {

    "use strict";

    const { h, iconButton, showError } = Continua.Elements;
    const { formatBpm, formatTime } = Continua.Formatting;

    const ROW_HEIGHT = 32;

    const scroller = h("div", { class: "continua-list", role: "grid", tabindex: "0" });
    const spacer = h("div", { class: "continua-list__spacer" });
    const empty = h("div", { class: "continua-list__empty" });

    scroller.append(spacer, empty);

    // Gets whether the track's tempo can be matched to the playing track's.
    const matchesPlaying = (track) => {

        const state = Continua.Player.getState();
        const tempo = state.current?.tempo;

        if (!tempo || !track.bpm || !track.canMix || track.id === state.current.trackId) return false;

        return [1, 2, 0.5].some(multiple => Math.abs(tempo / (track.bpm * multiple) - 1) <= Continua.Player.MAX_RATE_CHANGE);
    };

    const rowMenu = (row) => () => {

        const track = row.track;
        const items = [
            { text: "Play next", id: "continua-play-next", action: () => Continua.Player.playNext(track.id) },
            { text: "Add to the end of the queue", id: "continua-queue-end", action: () => Continua.Player.addToQueue(track.id) },
            { text: "Analysis...", id: "continua-analysis", action: () => Continua.Requests.continuaAnalysisWindow.notify(track.id) },
            { text: "Analyse again", id: "continua-reanalyse", action: () => Continua.Analyser.reanalyse(track.id).catch(showError) },
            { text: "Add to a new playlist...", id: "continua-new-playlist", action: () => library.playlists.newPlaylist([track.id]) }
        ];

        for (const playlist of Continua.Playlists.getAll()) {

            items.push({ text: "Add to " + playlist.name, id: "continua-add-to-" + playlist.id, action: () => Continua.Playlists.addTracks(playlist.id, [track.id]) });
        }

        if (row.playlistIndex !== undefined) {

            items.push({ text: "Remove from this playlist", id: "continua-remove-from-playlist", action: () => Continua.Playlists.removeTrackAt(library.source, row.playlistIndex) });
        }

        return items;
    };

    const renderRow = (row, index) => {

        const track = row.track;
        const isAvailable = Continua.Library.isAvailable(track.id);
        const state = Continua.Player.getState();
        const isPlaying = state.current?.trackId === track.id || state.incoming?.trackId === track.id;

        const bpmCell = h("div", { class: "continua-cell continua-cell--bpm" });

        if (track.bpm) {

            bpmCell.textContent = formatBpm(track.bpm, 2);
            bpmCell.title = "Analysed: " + track.bpm.toFixed(4) + " BPM" + (track.canMix ? "" : " (no mix points found)");
        }
        else if (track.tagBpm) {

            bpmCell.append(h("span", { class: "continua-unanalysed", title: "From the file's tag, not yet analysed" }, "~" + Math.round(track.tagBpm)));
        }

        if (matchesPlaying(track)) bpmCell.append(h("span", { class: "continua-match", title: "Can be beat-matched with the playing track" }));

        const actions = h("div", { class: "continua-cell continua-cell--actions" },
            iconButton("play", "Play now", () => Continua.Player.playNow(track.id)),
            iconButton("mixNow", "Mix into the playing track as soon as possible", () => Continua.Player.mixNow(track.id).catch(showError)),
            iconButton("queueNext", "Play next", () => Continua.Player.playNext(track.id)),
            iconButton("queueEnd", "Add to the end of the queue", () => Continua.Player.addToQueue(track.id)));

        if (row.playlistIndex !== undefined) {

            actions.append(iconButton("remove", "Remove from this playlist", () => Continua.Playlists.removeTrackAt(library.source, row.playlistIndex)));
        }

        const element = h("div", {
            class: "continua-row" + (index % 2 ? " continua-row--odd" : "") + (isAvailable ? "" : " continua-row--unavailable") +
                (isPlaying ? " continua-row--playing" : "") + (library.selectedId === track.id ? " continua-row--selected" : ""),
            role: "row",
            draggable: "true",
            style: `top: ${index * ROW_HEIGHT}px`,
            title: isAvailable ? null : "This track's folder isn't connected",
            onClick: () => { library.selectedId = track.id; renderVisibleRows(true); },
            onDblclick: () => Continua.Player.playNow(track.id),
            onDragstart: (event) => {

                event.dataTransfer.setData("text/x-continua-track", track.id);
                event.dataTransfer.effectAllowed = "copy";
            }
        },
            h("div", { class: "continua-cell continua-cell--title" }, track.title || ""),
            h("div", { class: "continua-cell continua-cell--artist" }, track.artist || ""),
            h("div", { class: "continua-cell continua-cell--album" }, track.album || ""),
            h("div", { class: "continua-cell continua-cell--genre" }, track.genre || ""),
            bpmCell,
            h("div", { class: "continua-cell continua-cell--duration" }, formatTime(track.duration)),
            actions);

        Ren.AddContextMenuItems(element, rowMenu(row));

        return element;
    };

    // Only the rows in view are on the page, as a library can have tens of thousands.
    let renderedRange = null;

    const renderVisibleRows = (force) => {

        const first = Math.max(0, Math.floor(scroller.scrollTop / ROW_HEIGHT) - 10);
        const last = Math.min(library.rows.length, Math.ceil((scroller.scrollTop + scroller.clientHeight) / ROW_HEIGHT) + 10);

        if (!force && renderedRange && renderedRange[0] === first && renderedRange[1] === last) return;

        renderedRange = [first, last];

        scroller.querySelectorAll(".continua-row").forEach(row => row.remove());

        const fragment = document.createDocumentFragment();

        for (let i = first; i < last; i++) fragment.append(renderRow(library.rows[i], i));

        scroller.append(fragment);
    };

    scroller.addEventListener("scroll", () => renderVisibleRows(false));
    new ResizeObserver(() => renderVisibleRows(false)).observe(scroller);

    // Enter plays the selected track; the arrow keys move the selection.
    scroller.addEventListener("keydown", (event) => {

        const index = library.rows.findIndex(row => row.track.id === library.selectedId);

        if (event.key === "Enter" && library.selectedId) {

            Continua.Player.playNow(library.selectedId);
        }
        else if (event.key === "ArrowDown" || event.key === "ArrowUp") {

            event.preventDefault();

            const next = Math.max(0, Math.min(library.rows.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));

            if (library.rows[next]) {

                library.selectedId = library.rows[next].track.id;

                const top = next * ROW_HEIGHT;

                if (top < scroller.scrollTop) scroller.scrollTop = top;
                else if (top + ROW_HEIGHT > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = top + ROW_HEIGHT - scroller.clientHeight;

                renderVisibleRows(true);
            }
        }
    });

    return {
        ROW_HEIGHT,
        scroller,
        spacer,
        empty,
        renderVisibleRows
    };
};
