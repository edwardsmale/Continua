/**
 * The library's rows: the tracks of what's shown (all of them, or a playlist's), searched and sorted.
 */
Continua.LibraryPanelRows = (library) => {

    "use strict";

    // A search term that's a BPM, or a range of them.
    const parseBpmRange = (text) => {

        const match = /^(\d{2,3}(?:\.\d+)?)(?:\s*-\s*(\d{2,3}(?:\.\d+)?))?$/.exec(text.trim());

        if (!match) return null;

        const low = parseFloat(match[1]);
        const high = match[2] ? parseFloat(match[2]) : null;

        return high === null ? { low: low - 1, high: low + 1 } : { low: Math.min(low, high), high: Math.max(low, high) };
    };

    const bpmOf = (track) => track.bpm || track.tagBpm || null;

    const getRows = () => {

        let list;

        if (library.source === "all") {

            list = Continua.Library.getTracks().map(track => ({ track }));
        }
        else {

            const playlist = Continua.Playlists.get(library.source);

            if (!playlist) {

                library.source = "all";

                return getRows();
            }

            // A playlist keeps its order, and may have a track more than once.
            list = playlist.trackIds
                .map((id, index) => ({ track: Continua.Library.getTrack(id), playlistIndex: index }))
                .filter(row => row.track);
        }

        const terms = library.searchText.toLowerCase().split(/\s+/).filter(Boolean);
        const bpmRange = parseBpmRange(library.searchText);

        list = list.filter(({ track }) => {

            if (library.genre && (track.genre || "") !== library.genre) return false;

            if (bpmRange) {

                const bpm = bpmOf(track);

                return bpm && bpm >= bpmRange.low && bpm <= bpmRange.high;
            }

            if (!terms.length) return true;

            const text = [track.title, track.artist, track.albumArtist, track.album, track.genre, track.year].join(" ").toLowerCase();

            return terms.every(term => text.includes(term));
        });

        const column = library.header.COLUMNS.find(item => item.key === library.sortKey);

        {

            if (column && (library.source === "all" || library.sortChosenForPlaylist)) {

                const direction = library.sortDescending ? -1 : 1;
                const value = (track) => column.key === "bpm" ? bpmOf(track) : track[column.key];

                list.sort((a, b) => {

                    const x = value(a.track);
                    const y = value(b.track);

                    if (column.numeric) return direction * ((x || 0) - (y || 0));

                    const compared = String(x || "").localeCompare(String(y || ""), undefined, { sensitivity: "base", numeric: true });

                    // Within an artist, by album and then track number.
                    if (compared === 0 && column.key === "artist") {

                        return direction * (String(a.track.album || "").localeCompare(String(b.track.album || "")) ||
                            (a.track.trackNumber || 0) - (b.track.trackNumber || 0));
                    }

                    return direction * compared;
                });
            }
        }

        return list;
    };

    return { getRows };
};
