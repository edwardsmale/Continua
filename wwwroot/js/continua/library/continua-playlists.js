Continua.Playlists = (() => {

    "use strict";

    let playlists = [];

    const changed = () => Continua.Events.continuaPlaylistsChanged.notify();

    const load = async () => {

        playlists = await Continua.Store.getAll("playlists");
        changed();
    };

    const getAll = () => playlists;

    const get = (id) => playlists.find(playlist => playlist.id === id) || null;

    const create = async (name, trackIds) => {

        const playlist = { name, trackIds: trackIds || [], createdOn: Date.now() };

        playlist.id = await Continua.Store.put("playlists", playlist);
        playlists.push(playlist);
        changed();

        return playlist;
    };

    const save = async (playlist) => {

        await Continua.Store.put("playlists", playlist);
        changed();
    };

    const rename = (id, name) => {

        const playlist = get(id);

        if (!playlist) return;

        playlist.name = name;
        save(playlist);
    };

    const addTracks = (id, trackIds) => {

        const playlist = get(id);

        if (!playlist) return;

        playlist.trackIds = playlist.trackIds.concat(trackIds);
        save(playlist);
    };

    const removeTrackAt = (id, index) => {

        const playlist = get(id);

        if (!playlist) return;

        playlist.trackIds.splice(index, 1);
        save(playlist);
    };

    const moveTrack = (id, from, to) => {

        const playlist = get(id);

        if (!playlist) return;

        const [trackId] = playlist.trackIds.splice(from, 1);

        playlist.trackIds.splice(to, 0, trackId);
        save(playlist);
    };

    const remove = async (id) => {

        playlists = playlists.filter(playlist => playlist.id !== id);
        await Continua.Store.remove("playlists", id);
        changed();
    };

    /**
     * Keeps what tracks being taken out of the library are with the playlists they're in (as
     * lostTracks, by id), to find them by if they're added again.
     */
    const rememberTracks = async (tracks) => {

        const removed = new Map(tracks.map(track => [track.id, track]));

        for (const playlist of playlists) {

            const lost = playlist.trackIds.filter(trackId => removed.has(trackId));

            if (!lost.length) continue;

            playlist.lostTracks ??= {};

            for (const trackId of lost) {

                const { title, artist, album, duration, stamp } = removed.get(trackId);

                playlist.lostTracks[trackId] = { title, artist, album, duration, stamp };
            }

            await Continua.Store.put("playlists", playlist);
        }
    };

    /**
     * Puts other tracks in the place of some, given a map of the one's id to the other's.
     */
    const replaceTracks = async (newIds) => {

        let isAnyReplaced = false;

        for (const playlist of playlists) {

            if (!playlist.trackIds.some(trackId => newIds.has(trackId))) continue;

            playlist.trackIds = playlist.trackIds.map(trackId => newIds.get(trackId) || trackId);

            if (playlist.lostTracks) {

                for (const trackId of newIds.keys()) {
                    delete playlist.lostTracks[trackId];
                }
            }

            await Continua.Store.put("playlists", playlist);
            isAnyReplaced = true;
        }

        if (isAnyReplaced) changed();
    };

    /**
     * Finds the tracks playlists have lost, if they've been added to the library again.
     */
    const relink = async () => {

        let find = null;
        let isAnyMoved = false;

        for (const playlist of playlists) {

            const moved = new Map();

            for (const trackId of new Set(playlist.trackIds)) {

                if (!Continua.Library.isLost(trackId)) continue;

                find ??= Continua.LibraryTrackFinder.createTrackFinder();

                const track = find(
                    trackId,
                    playlist.lostTracks?.[trackId] || Continua.Library.getTrack(trackId));

                if (track) moved.set(trackId, track.id);
            }

            if (!moved.size) continue;

            playlist.trackIds = playlist.trackIds.map(trackId => moved.get(trackId) || trackId);

            if (playlist.lostTracks) {

                for (const trackId of moved.keys()) {
                    delete playlist.lostTracks[trackId];
                }
            }

            await Continua.Store.put("playlists", playlist);
            isAnyMoved = true;
        }

        if (isAnyMoved) changed();
    };

    Continua.Events.continuaFoldersRead.handle(() => relink().catch(error => console.error(error)));

    return {
        load,
        getAll,
        get,
        create,
        rename,
        addTracks,
        removeTrackAt,
        moveTrack,
        remove,
        rememberTracks,
        replaceTracks
    };
})();
