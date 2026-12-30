/**
 * The playlists, down the side of the library.
 */
Continua.LibraryPanelPlaylists = (library) => {

    "use strict";

    const { h } = Continua.Elements;

    const sources = h("nav", { class: "continua-sources", "aria-label": "Library and playlists" });

    const newPlaylist = (trackIds) => {

        Ren.CreateTextEditorPopupWindow(
            "New playlist",
            "Playlist " + (Continua.Playlists.getAll().length + 1),
            (name) => {

                name = name.replace(/\s+/g, " ").trim();

                if (!name) return;

                Continua.Playlists.create(name, trackIds)
                    .then(playlist => { library.source = playlist.id; library.refresh(); });
            });
    };

    const renderSources = () => {

        sources.innerHTML = "";

        const item = (key, text, countText, extra) => {

            const button = h(
                "button",
                {
                    type: "button",
                    class: "continua-source" +
                        (library.source === key ? " continua-source--selected" : ""),
                    onClick: () => { library.source = key; library.refresh(); }
                },
                h("span", { class: "continua-source__name" }, text),
                h("span", { class: "continua-source__count" }, countText));

            // Tracks dropped on a playlist are added to it.
            if (extra?.playlistId) {

                button.addEventListener("dragover", (event) => {

                    event.preventDefault();
                    button.classList.add("continua-source--drop");
                });
                button.addEventListener(
                    "dragleave",
                    () => button.classList.remove("continua-source--drop"));
                button.addEventListener("drop", (event) => {

                    event.preventDefault();
                    button.classList.remove("continua-source--drop");

                    const trackId = event.dataTransfer.getData("text/x-continua-track");

                    if (trackId) Continua.Playlists.addTracks(extra.playlistId, [trackId]);
                });

                Ren.AddContextMenuItems(button, () => [
                    {
                        text: "Rename playlist...",
                        id: "continua-rename-playlist",
                        action: () => renamePlaylist(extra.playlistId)
                    },
                    {
                        text: "Delete playlist",
                        id: "continua-delete-playlist",
                        action: () => deletePlaylist(extra.playlistId)
                    }
                ]);
            }

            return button;
        };

        sources.append(
            h("div", { class: "continua-sources__heading" }, "Library"),
            item("all", "All songs", String(Continua.Library.getTracks().length)),
            h("div", { class: "continua-sources__heading" }, "Playlists"));

        const playlists = Continua.Playlists.getAll();

        if (!playlists.length) {
            sources.append(h(
                "div",
                { class: "continua-sources__none" },
                "None yet: make one, or save the queue as one."));
        }

        for (const playlist of playlists) {
            sources.append(item(
                playlist.id,
                playlist.name,
                String(playlist.trackIds.length),
                { playlistId: playlist.id }));
        }
    };

    const renamePlaylist = (id) => {

        const playlist = Continua.Playlists.get(id);

        if (!playlist) return;

        Ren.CreateTextEditorPopupWindow("Rename playlist", playlist.name, (name) => {

            name = name.replace(/\s+/g, " ").trim();

            if (name) Continua.Playlists.rename(id, name);
        });
    };

    const deletePlaylist = (id) => {

        const playlist = Continua.Playlists.get(id);

        if (!playlist) return;

        Ren.PopupConfirm("Delete the playlist " + playlist.name + "?", "Delete playlist", () => {

            Continua.Playlists.remove(id);

            if (library.source === id) library.source = "all";

            library.refresh();
        });
    };

    return {
        sources,
        newPlaylist,
        renderSources,
        renamePlaylist,
        deletePlaylist
    };
};
