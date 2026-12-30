/**
 * Reads the title, artist, album, genre, BPM and so on from MP3 (ID3), M4A (MP4), FLAC and Ogg
 * files.
 */
Continua.Tags = (() => {

    "use strict";

    const { cleanText, GENRES } = Continua.TagsBytes;

    const parseGenre = (genre) => {

        genre = cleanText(genre);

        // "(17)", "(17)Rock" or "17".
        const match = /^\((\d+)\)(.*)$/.exec(genre) || /^(\d+)$/.exec(genre);

        if (match) return (match[2] && match[2].trim()) || GENRES[+match[1]] || genre;

        return genre;
    };

    const parseNumber = (text) => {

        const value = parseFloat(String(text || "").replace(",", "."));

        return isFinite(value) && value > 0 ? value : null;
    };

    /**
     * Reads a file's tags.  What a file hasn't got is guessed from its path, as music
     * libraries are usually laid out as Artist/Album/NN Title.
     *
     * @returns {object} title, artist, albumArtist, album, genre, year, trackNumber, bpm (the
     *   tag's, a number or null) and duration (seconds, or null where it isn't known until
     *   the track is decoded).
     */
    const read = async (file, path) => {

        const tags = {};

        try {

            const extension = path.split(".").pop().toLowerCase();

            if (extension === "flac") {
                await Continua.TagsVorbis.readFlac(file, tags);
            }
            else if (extension === "ogg" || extension === "oga" || extension === "opus") {
                await Continua.TagsVorbis.readOgg(file, tags);
            }
            else if (["m4a", "mp4", "aac", "alac", "m4b"].includes(extension) &&
                await Continua.TagsMp4.readMp4(file, tags)) {

                // It has been read.
            }
            else {

                await Continua.TagsId3.readId3v2(file, tags);
                await Continua.TagsId3.readId3v1(file, tags);
            }
        }
        catch (error) {

            console.warn("Continua couldn't read the tags of " + path, error);
        }

        const parts = path.split("/");
        const fileName = parts[parts.length - 1].replace(/\.[^.]+$/, "");

        return {
            title: tags.title || fileName.replace(/^\d+[-. ]+/, ""),
            artist: tags.artist || tags.albumArtist ||
                (parts.length >= 3 ? parts[parts.length - 3] : ""),
            albumArtist: tags.albumArtist || "",
            album: tags.album || (parts.length >= 2 ? parts[parts.length - 2] : ""),
            genre: parseGenre(tags.genre),
            year: (tags.year || "").substring(0, 4),
            trackNumber: parseInt(tags.trackNumber, 10) || null,
            tagBpm: parseNumber(tags.bpm),
            duration: tags.duration || null
        };
    };

    return { read };
})();
