/**
 * The library's rows: the tracks of what's shown (all of them, or a playlist's), and which of them
 * the search box and the choice of genre keep.
 */
Continua.LibraryPanelRows = (library) => {

    "use strict";

    const { compare } = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

    // A search term that's a BPM, or a range of them.
    const parseBpmRange = (text) => {

        const match = /^(\d{2,3}(?:\.\d+)?)(?:\s*-\s*(\d{2,3}(?:\.\d+)?))?$/.exec(text.trim());

        if (!match) return null;

        const low = parseFloat(match[1]);
        const high = match[2] ? parseFloat(match[2]) : null;

        return high === null
            ? { low: low - 1, high: low + 1 }
            : { low: Math.min(low, high), high: Math.max(low, high) };
    };

    /**
     * Gets the rows before the grid sorts them, which is the order it leaves rows in that sort the
     * same: a playlist's own order, or by artist, then album and then track number.  Each has a
     * key, which no other row has.
     */
    const getRows = () => {

        if (library.source === "all") {

            return Continua.Library.getTracks()
                .sort((a, b) => compare(a.artist || "", b.artist || "") ||
                    compare(a.album || "", b.album || "") ||
                    (a.trackNumber || 0) - (b.trackNumber || 0))
                .map(track => ({ key: track.id, track }));
        }

        const playlist = Continua.Playlists.get(library.source);

        if (!playlist) {

            library.source = "all";

            return getRows();
        }

        // A playlist may have a track more than once, so a key has which time it is as well.
        const counts = new Map();

        const getKey = (id) => {

            counts.set(id, (counts.get(id) || 0) + 1);

            return id + "#" + counts.get(id);
        };

        return playlist.trackIds
            .map((id, index) =>
                ({ key: getKey(id), track: Continua.Library.getTrack(id), playlistIndex: index }))
            .filter(row => row.track);
    };

    /**
     * Gets a function that says whether a row is kept by the search and the genre, or null if they
     * keep them all.
     */
    const getFilter = () => {

        const terms = library.searchText.toLowerCase().split(/\s+/).filter(Boolean);
        const bpmRange = parseBpmRange(library.searchText);

        if (!terms.length && !library.genre) return null;

        return ({ track }) => {

            if (library.genre && (track.genre || "") !== library.genre) return false;

            if (bpmRange) {

                const bpm = library.columns.getBpm(track);

                return !!bpm && bpm >= bpmRange.low && bpm <= bpmRange.high;
            }

            if (!terms.length) return true;

            const text = [
                track.title, track.artist, track.albumArtist, track.album, track.genre, track.year
            ].join(" ").toLowerCase();

            return terms.every(term => text.includes(term));
        };
    };

    return { compare, getRows, getFilter };
};
