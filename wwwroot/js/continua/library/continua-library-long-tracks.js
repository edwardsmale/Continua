/**
 * The tracks that are too long to be songs, such as DJ mixes and audiobooks.  They're never
 * analysed, nor put in lists that Continua makes, such as a shuffle, but can still be played.
 */
Continua.LibraryLongTracks = (() => {

    "use strict";

    // The longest a track may be, in minutes.
    const MAX_MINUTES = 20;

    // The smallest file, in bytes, that could be a long track: at 64 kbps.
    const MIN_FILE_SIZE = MAX_MINUTES * 60 * 64000 / 8;

    // How many files are measured at once.
    const NUM_AT_ONCE = 8;

    /**
     * Gets a value indicating whether a track is known to be too long.
     */
    const isTooLong = (track) => track?.duration > MAX_MINUTES * 60;

    /**
     * Throws an error if a track is known to be too long to analyse.
     */
    const check = (track) => {

        if (isTooLong(track)) {
            throw new Error(
                "This track is longer than " + MAX_MINUTES + " minutes, so it isn't analysed.");
        }
    };

    /**
     * Measures a track, if it isn't known how long it is, as few MP3s say.
     */
    const measure = async (track) => {

        if (await Continua.LibraryDuplicates.measureTrack(track)) {
            await Continua.Library.updateTrack(track.id, { duration: track.duration });
        }
    };

    // A track's stamp starts with its file's size.
    const couldBeTooLong = (track) => !track.duration &&
        parseInt(track.stamp, 10) >= MIN_FILE_SIZE;

    /**
     * Gets the ids of those tracks that aren't too long, measuring any that could be.
     */
    const leaveOut = async (trackIds) => {

        const tracks = trackIds.map(id => Continua.Library.getTrack(id)).filter(Boolean);
        const unmeasured = tracks.filter(couldBeTooLong);
        let next = 0;

        const measureRest = async () => {
            while (next < unmeasured.length) {
                await measure(unmeasured[next++]);
            }
        };

        await Promise.all(Array.from({ length: NUM_AT_ONCE }, measureRest));

        return tracks.filter(track => !isTooLong(track)).map(track => track.id);
    };

    return { MAX_MINUTES, isTooLong, check, measure, leaveOut };
})();
