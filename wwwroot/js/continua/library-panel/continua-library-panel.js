/**
 * The music library: the folders and playlists down the side, and the tracks, searchable (by title, artist, album or
 * genre, or by BPM, as 120-128) and sortable, each with buttons to play it now, mix it in now, play it next, or add it to
 * the end of the queue.  Its parts are in the files beside this.
 */
Continua.LibraryPanel = () => {

    "use strict";

    const { h, icon, showError } = Continua.Elements;

    // What's shown, which the library's parts share.
    const library = {

        // "all", or a playlist's id.
        source: "all",
        sortKey: "artist",
        sortDescending: false,

        // A playlist is shown in its own order until a column is clicked.
        sortChosenForPlaylist: false,
        searchText: "",
        genre: "",
        rows: [],
        selectedId: null
    };

    library.transfer = Continua.LibraryPanelTransfer();
    library.folders = Continua.LibraryPanelFolders();
    library.playlists = Continua.LibraryPanelPlaylists(library);
    library.filters = Continua.LibraryPanelFilters(library);
    library.query = Continua.LibraryPanelRows(library);
    library.header = Continua.LibraryPanelHeader(library);
    library.list = Continua.LibraryPanelList(library);

    const element = h("section", { class: "continua-library", "aria-label": "Library" });

    const side = h("div", { class: "continua-library__side" },
        library.playlists.sources,
        h("div", { class: "continua-library__side-buttons" },
            h("button", {
                type: "button", class: "continua-button continua-button--wide", html: icon("playlistAdd") + "<span>New playlist</span>",
                onClick: () => library.playlists.newPlaylist([])
            }),
            h("button", {
                type: "button", class: "continua-button continua-button--wide", html: icon("folder") + "<span>Add music folder</span>",
                onClick: () => Continua.LibraryFolders.addFolder().catch(showError)
            })),
        library.folders.folderList,
        h("div", { class: "continua-library__transfer" }, library.transfer.exportButton, library.transfer.importButton),
        h("label", { class: "continua-background-toggle" }, library.folders.backgroundToggle, "Analyse in the background"),
        library.transfer.status);

    const main = h("div", { class: "continua-library__main" },
        h("div", { class: "continua-library__top" }, library.header.heading, library.header.count, library.header.listActions),
        h("div", { class: "continua-library__filters" }, library.filters.search, library.filters.genreSelect),
        library.header.header,
        library.list.scroller);

    element.append(side, main);

    const refresh = () => {

        library.rows = library.query.getRows();

        library.list.spacer.style.height = library.rows.length * library.list.ROW_HEIGHT + "px";

        if (!Continua.Library.getFolders().length) {

            library.list.empty.innerHTML = "";
            library.list.empty.append(
                h("p", {}, "Continua plays the music on this computer.  Add a folder of music to begin."),
                h("p", {}, "Its files stay here: they're read by your browser, analysed for their beats and phrases, and played, all on this computer."),
                h("button", {
                    type: "button", class: "continua-button continua-button--primary", html: icon("folder") + "<span>Add music folder</span>",
                    onClick: () => Continua.LibraryFolders.addFolder().catch(showError)
                }));

            library.list.empty.hidden = false;
        }
        else if (!library.rows.length) {

            library.list.empty.textContent = library.source === "all" ? "No tracks match." : "This playlist is empty: drag tracks onto its name, or use their menus.";
            library.list.empty.hidden = false;
        }
        else {

            library.list.empty.hidden = true;
        }

        library.playlists.renderSources();
        library.header.renderHeader();
        library.header.renderTop();
        library.list.renderVisibleRows(true);
    };

    library.refresh = refresh;

    Continua.Events.continuaLibraryChanged.handle(() => { library.filters.renderGenres(); library.folders.renderFolders(); refresh(); });
    Continua.Events.continuaPlaylistsChanged.handle(() => refresh());
    Continua.Events.continuaPlayerChanged.handle(() => library.list.renderVisibleRows(true));

    Continua.Events.continuaAnalysisProgress.handle((progress) => {

        library.transfer.status.textContent = progress?.text ? progress.text + (progress.fraction !== null && progress.fraction !== undefined ? " " + Math.round(progress.fraction * 100) + "%" : "") : "";
    });

    library.filters.renderGenres();
    library.folders.renderFolders();
    refresh();

    // Everything starts once the page's visualisations are in place.
    setTimeout(() => Continua.StartUp.start(), 0);

    return { element };
};

Continua.Visualisations.register("ContinuaLibrary", "ren-continua-library", Continua.LibraryPanel);
