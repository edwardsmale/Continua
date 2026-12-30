/**
 * Finds the tracks that playlists and test cases have lost, once their folder has been added to the
 * library again.
 */
Continua.LibraryTrackFinder = (() => {

    "use strict";

    const Contents = Continua.LibraryContents;

    /**
     * Makes a function that finds a lost track among those that can be played.  A folder taken out
     * of the library and added again is a new one, as is one added by way of the folder it's in, so
     * its tracks have new ids.
     *
     * The function takes the track's old id, its title, artist, album, duration and stamp as far as
     * they're known, and optionally whether a track may be chosen.  It goes by its being the same
     * file, or else by the path, or else by artist and title (on the same album, if there is one),
     * in each case checking the duration.  With only the path to go by, it must be the only track
     * with it.
     */
    const createTrackFinder = () => {

        const byFileName = new Map();
        const byTitle = new Map();

        const addTo = (map, key, track) => {

            if (map.has(key)) {
                map.get(key).push(track);
            }
            else {
                map.set(key, [track]);
            }
        };

        for (const track of Contents.tracks.values()) {

            if (!Continua.Library.isAvailable(track.id)) continue;

            addTo(byFileName, track.path.split("/").pop(), track);
            addTo(byTitle, track.title, track);
        }

        return (lostId, details, isAllowed = () => true) => {

            // A track's id is its folder's and then its path in the folder.
            const path = lostId.slice(lostId.indexOf(":") + 1);

            const isPossible = (track) => isAllowed(track) &&
                (!track.duration || !details?.duration ||
                    Math.abs(track.duration - details.duration) < 2);

            const sameName = (byFileName.get(path.split("/").pop()) || []).filter(isPossible);
            const sameFile = details?.stamp &&
                sameName.find(track => track.stamp === details.stamp);

            if (sameFile) return sameFile;

            const samePath = sameName.filter(track => track.path === path);
            const partlySamePath = sameName.filter(track => path.endsWith("/" + track.path) ||
                track.path.endsWith("/" + path));
            const matches = samePath.length ? samePath : partlySamePath;

            if (!details) return matches.length === 1 ? matches[0] : null;

            if (matches.length) return matches[0];

            const sameTitle = (details.title && byTitle.get(details.title) || [])
                .filter(track => isPossible(track) &&
                    (track.artist || "") === (details.artist || ""));

            return sameTitle.find(track => (track.album || "") === details.album) || sameTitle[0] ||
                null;
        };
    };

    return { createTrackFinder };
})();
