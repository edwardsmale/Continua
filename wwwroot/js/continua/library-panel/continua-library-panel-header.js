/**
 * The top of the library's list: its name, how many tracks it has, and its buttons.
 */
Continua.LibraryPanelHeader = (library) => {

    "use strict";

    const { h, icon, iconButton, showError } = Continua.Elements;

    const heading = h("h2", { class: "continua-library__heading" });
    const count = h("span", { class: "continua-library__count" });
    const listActions = h("div", { class: "continua-library__actions" });

    // Without the tracks that are too long to be songs.
    const shuffle = async (trackIds) => {

        const songs = await Continua.LibraryLongTracks.leaveOut(trackIds);

        if (trackIds.length && !songs.length) {
            throw new Error(
                "These are all longer than " + Continua.LibraryLongTracks.MAX_MINUTES +
                " minutes, so there are none to shuffle.");
        }

        Continua.Player.playAll(Continua.Player.shuffleForMixing(songs));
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
                iconButton(
                    "edit",
                    "Rename this playlist",
                    () => library.playlists.renamePlaylist(library.source)),
                iconButton(
                    "clear",
                    "Delete this playlist",
                    () => library.playlists.deletePlaylist(library.source)));
        }

        listActions.prepend(
            h(
                "button",
                {
                    type: "button",
                    class: "continua-button",
                    html: icon("play") + "<span>Play all</span>",
                    onClick: () => Continua.Player.playAll(ids())
                }),
            h(
                "button",
                {
                    type: "button",
                    class: "continua-button",
                    html: icon("shuffle") + "<span>Shuffle</span>",
                    title: "Play these in a random order that mixes well: each track's tempo " +
                        "near the last's.  Those longer than " +
                        Continua.LibraryLongTracks.MAX_MINUTES + " minutes are left out.",
                    onClick: () => shuffle(ids()).catch(showError)
                }),
            h(
                "button",
                {
                    type: "button",
                    class: "continua-button",
                    html: icon("queueEnd") + "<span>Queue all</span>",
                    onClick: () => Continua.Player.addToQueue(ids())
                }));

        count.textContent = library.rows.length +
            (library.rows.length === 1 ? " track" : " tracks");
    };

    return {
        heading,
        count,
        listActions,
        renderTop
    };
};
