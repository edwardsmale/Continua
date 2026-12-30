/**
 * The ID3 tags of MP3 files.
 */
Continua.TagsId3 = (() => {

    "use strict";

    const { cleanText, GENRES, latin1, readBytes, utf8 } = Continua.TagsBytes;

    const decodeId3Text = (bytes) => {

        if (bytes.length === 0) return "";

        const encoding = bytes[0];
        const body = bytes.subarray(1);

        if (encoding === 0) return cleanText(latin1(body));

        if (encoding === 3) return cleanText(utf8.decode(body));

        if (encoding === 1 || encoding === 2) {

            let littleEndian = encoding === 1;
            let start = 0;

            if (body.length >= 2 && body[0] === 0xFF && body[1] === 0xFE) {

                littleEndian = true;
                start = 2;
            }
            else if (body.length >= 2 && body[0] === 0xFE && body[1] === 0xFF) {

                littleEndian = false;
                start = 2;
            }

            let text = "";

            for (let i = start; i + 1 < body.length; i += 2) {

                const code = littleEndian
                    ? body[i] | (body[i + 1] << 8)
                    : (body[i] << 8) | body[i + 1];

                // A BOM in the middle starts another string of a multi-valued frame.
                if (code === 0xFEFF) continue;

                text += String.fromCharCode(code);
            }

            return cleanText(text);
        }

        return "";
    };

    const synchsafe = (bytes, offset) =>
        (bytes[offset] << 21) | (bytes[offset + 1] << 14) |
            (bytes[offset + 2] << 7) | bytes[offset + 3];

    const readId3v2 = async (file, tags) => {

        const header = await readBytes(file, 0, 10);

        if (latin1(header.subarray(0, 3)) !== "ID3") return false;

        const version = header[3];
        const size = synchsafe(header, 6);
        const bytes = await readBytes(file, 10, Math.min(size, 4 * 1024 * 1024));

        const frameNames = version === 2
            ? {
                TT2: "title",
                TP1: "artist",
                TP2: "albumArtist",
                TAL: "album",
                TCO: "genre",
                TBP: "bpm",
                TRK: "trackNumber",
                TYE: "year"
            }
            : {
                TIT2: "title",
                TPE1: "artist",
                TPE2: "albumArtist",
                TALB: "album",
                TCON: "genre",
                TBPM: "bpm",
                TRCK: "trackNumber",
                TYER: "year",
                TDRC: "year"
            };

        const idLength = version === 2 ? 3 : 4;
        const headerLength = version === 2 ? 6 : 10;

        let offset = 0;

        // An extended header is skipped.
        if (version >= 3 && (header[5] & 0x40)) {
            offset = version === 4
                ? synchsafe(bytes, 0)
                : ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) + 4;
        }

        while (offset + headerLength <= bytes.length) {

            const id = latin1(bytes.subarray(offset, offset + idLength));

            if (!/^[A-Z0-9]+$/.test(id)) break;

            const frameSize = version === 2
                ? (bytes[offset + 3] << 16) | (bytes[offset + 4] << 8) | bytes[offset + 5]
                : version === 4
                    ? synchsafe(bytes, offset + 4)
                    : ((bytes[offset + 4] << 24) | (bytes[offset + 5] << 16) |
                        (bytes[offset + 6] << 8) | bytes[offset + 7]) >>> 0;

            const start = offset + headerLength;

            if (frameSize <= 0 || start + frameSize > bytes.length) break;

            const name = frameNames[id];

            if (name && !tags[name]) {
                tags[name] = decodeId3Text(bytes.subarray(start, start + frameSize));
            }

            offset = start + frameSize;
        }

        return true;
    };

    const readId3v1 = async (file, tags) => {

        if (file.size < 128) return;

        const bytes = await readBytes(file, file.size - 128, 128);

        if (latin1(bytes.subarray(0, 3)) !== "TAG") return;

        const field = (start, length) => cleanText(latin1(bytes.subarray(start, start + length)));

        tags.title ||= field(3, 30);
        tags.artist ||= field(33, 30);
        tags.album ||= field(63, 30);
        tags.year ||= field(93, 4);

        if (!tags.genre && bytes[127] < GENRES.length) tags.genre = GENRES[bytes[127]];
    };

    return { readId3v2, readId3v1 };
})();
