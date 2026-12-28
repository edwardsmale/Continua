/**
 * The top of the library's list: its name, its buttons and its columns' headings.
 */
Continua.LibraryPanelHeader = (library) => {

    "use strict";

    const { h, icon, iconButton } = Continua.Elements;

    const COLUMNS = [
        { key: "title", heading: "Title" },
        { key: "artist", heading: "Artist" },
        { key: "album", heading: "Album" },
        { key: "genre", heading: "Genre" },
        { key: "bpm", heading: "BPM", numeric: true },
        { key: "duration", heading: "Time", numeric: true }
    ];

    const heading = h("h2", { class: "continua-library__heading" });
    const count = h("span", { class: "continua-library__count" });
    const listActions = h("div", { class: "continua-library__actions" });

    const header = h("div", { class: "continua-row continua-row--header", role: "row" });

    const renderHeader = () => {

        header.innerHTML = "";

        for (const column of COLUMNS) {

            const isSorted = library.sortKey === column.key && (library.source === "all" || library.sortChosenForPlaylist);

            header.append(h("button", {
                type: "button",
                class: "continua-cell continua-cell--" + column.key + " continua-header-cell" + (isSorted ? " continua-header-cell--sorted" : ""),
                "aria-sort": isSorted ? (library.sortDescending ? "descending" : "ascending") : null,
                onClick: () => {

                    if (library.sortKey === column.key && (library.source === "all" || library.sortChosenForPlaylist)) library.sortDescending = !library.sortDescending;
                    else { library.sortKey = column.key; library.sortDescending = false; }

                    if (library.source !== "all") library.sortChosenForPlaylist = true;

                    library.refresh();
                }
            }, column.heading, isSorted ? (library.sortDescending ? " ▾" : " ▴") : ""));
        }

        header.append(h("div", { class: "continua-cell continua-cell--actions" }));
    };

    const renderTop = () => {

        listActions.innerHTML = "";

        const ids = () => library.rows.map(row => row.track.id);

        if (library.source === "all") {

            heading.textContent = "All songs";
        }
        else {

            const playlist = Continua.Playlists.get(library.source);

            heading.textContent = playlist ? playlist.name : "";

            listActions.append(
                iconButton("edit", "Rename this playlist", () => library.playlists.renamePlaylist(library.source)),
                iconButton("clear", "Delete this playlist", () => library.playlists.deletePlaylist(library.source)));
        }

        listActions.prepend(
            h("button", { type: "button", class: "continua-button", html: icon("play") + "<span>Play all</span>", onClick: () => Continua.Player.playAll(ids()) }),
            h("button", {
                type: "button", class: "continua-button", html: icon("shuffle") + "<span>Shuffle</span>",
                title: "Play these in a random order that mixes well: each track's tempo near the last's",
                onClick: () => Continua.Player.playAll(Continua.Player.shuffleForMixing(ids()))
            }),
            h("button", {
                type: "button", class: "continua-button", html: icon("queueEnd") + "<span>Queue all</span>",
                onClick: () => Continua.Player.addToQueue(ids())
            }));

        count.textContent = library.rows.length + (library.rows.length === 1 ? " track" : " tracks");
    };

    return {
        COLUMNS,
        heading,
        count,
        listActions,
        header,
        renderHeader,
        renderTop
    };
};
