/**
 * The tags of FLAC and Ogg files, which are Vorbis comments.
 */
Continua.TagsVorbis = (() => {

    "use strict";

    const { cleanText, latin1, readBytes, readUint32, utf8 } = Continua.TagsBytes;

    const readVorbisComments = (bytes, offset, tags) => {

        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

        if (offset + 4 > bytes.length) return;

        const vendorLength = view.getUint32(offset, true);

        offset += 4 + vendorLength;

        if (offset + 4 > bytes.length) return;

        const count = view.getUint32(offset, true);

        offset += 4;

        const names = {
            TITLE: "title",
            ARTIST: "artist",
            ALBUMARTIST: "albumArtist",
            ALBUM: "album",
            GENRE: "genre",
            BPM: "bpm",
            TEMPO: "bpm",
            TRACKNUMBER: "trackNumber",
            DATE: "year"
        };

        for (let i = 0; i < count && offset + 4 <= bytes.length; i++) {

            const length = view.getUint32(offset, true);

            offset += 4;

            const comment =
                utf8.decode(bytes.subarray(offset, Math.min(bytes.length, offset + length)));

            offset += length;

            const equals = comment.indexOf("=");

            if (equals < 0) continue;

            const name = names[comment.substring(0, equals).toUpperCase()];

            if (name && !tags[name]) tags[name] = cleanText(comment.substring(equals + 1));
        }
    };

    const readFlac = async (file, tags) => {

        const bytes = await readBytes(file, 0, Math.min(file.size, 1024 * 1024));

        if (latin1(bytes.subarray(0, 4)) !== "fLaC") return false;

        let offset = 4;

        while (offset + 4 <= bytes.length) {

            const isLast = (bytes[offset] & 0x80) !== 0;
            const type = bytes[offset] & 0x7F;
            const length = (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
            const start = offset + 4;

            if (type === 0 && start + 18 <= bytes.length) {

                const sampleRate =
                    (bytes[start + 10] << 12) | (bytes[start + 11] << 4) | (bytes[start + 12] >> 4);
                const totalSamples = (bytes[start + 13] & 0x0F) * 4294967296 +
                    readUint32(bytes, start + 14);

                if (sampleRate) tags.duration = totalSamples / sampleRate;
            }
            else if (type === 4) {
                readVorbisComments(bytes.subarray(start, start + length), 0, tags);
            }

            if (isLast) break;

            offset = start + length;
        }

        return true;
    };

    const readOgg = async (file, tags) => {

        const bytes = await readBytes(file, 0, Math.min(file.size, 256 * 1024));

        if (latin1(bytes.subarray(0, 4)) !== "OggS") return false;

        const text = latin1(bytes);

        for (const marker of ["\x03vorbis", "OpusTags"]) {

            const index = text.indexOf(marker);

            if (index >= 0) {

                readVorbisComments(bytes, index + marker.length, tags);
                break;
            }
        }

        return true;
    };

    return { readFlac, readOgg };
})();
