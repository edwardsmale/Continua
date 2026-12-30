/**
 * The menu of a row in the library.
 */
Continua.LibraryPanelMenu = (library) => {

    "use strict";

    const { showError } = Continua.Elements;

    const getItems = (row) => {

        const { track } = row;

        const items = [
            {
                text: "Play next",
                id: "continua-play-next",
                action: () => Continua.Player.playNext(track.id)
            },
            {
                text: "Add to the end of the queue",
                id: "continua-queue-end",
                action: () => Continua.Player.addToQueue(track.id)
            },
            {
                text: "Analysis...",
                id: "continua-analysis",
                action: () => Continua.Requests.continuaAnalysisWindow.notify(track.id)
            },
            {
                text: "Analyse again",
                id: "continua-reanalyse",
                action: () => Continua.Analyser.reanalyse(track.id).catch(showError)
            },
            {
                text: "Add to a new playlist...",
                id: "continua-new-playlist",
                action: () => library.playlists.newPlaylist([track.id])
            }
        ];

        for (const playlist of Continua.Playlists.getAll()) {
            items.push({
                text: "Add to " + playlist.name,
                id: "continua-add-to-" + playlist.id,
                action: () => Continua.Playlists.addTracks(playlist.id, [track.id])
            });
        }

        if (row.playlistIndex !== undefined) {
            items.push({
                text: "Remove from this playlist",
                id: "continua-remove-from-playlist",
                action: () => Continua.Playlists.removeTrackAt(library.source, row.playlistIndex)
            });
        }

        return items;
    };

    return { getItems };
};
