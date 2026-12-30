/**
 * The tags of M4A (MP4) files, in their atoms.
 */
Continua.TagsMp4 = (() => {

    "use strict";

    const { cleanText, GENRES, latin1, readBytes, readUint32, utf8 } = Continua.TagsBytes;

    // Finds the atoms in bytes[start, stop), as { type, start (of the body), stop }.
    const atoms = (bytes, start, stop) => {

        const result = [];
        let offset = start;

        while (offset + 8 <= stop) {

            let size = readUint32(bytes, offset);
            const type = latin1(bytes.subarray(offset + 4, offset + 8));
            let headerSize = 8;

            if (size === 1) {

                size = readUint32(bytes, offset + 12) + readUint32(bytes, offset + 8) * 4294967296;
                headerSize = 16;
            }
            else if (size === 0) {
                size = stop - offset;
            }

            if (size < headerSize) break;

            result.push({ type, start: offset + headerSize, stop: Math.min(stop, offset + size) });
            offset += size;
        }

        return result;
    };

    const readMp4 = async (file, tags) => {

        // The top-level atoms are walked by their headers alone, as the media data is large and
        // the moov atom, which has the tags, may be at either end.
        let offset = 0;
        let moov = null;

        while (offset + 8 <= file.size) {

            const header = await readBytes(file, offset, 16);
            let size = readUint32(header, 0);
            const type = latin1(header.subarray(4, 8));

            if (offset === 0 && type !== "ftyp") return false;

            if (size === 1) {
                size = readUint32(header, 12) + readUint32(header, 8) * 4294967296;
            }
            else if (size === 0) {
                size = file.size - offset;
            }

            if (size < 8) break;

            if (type === "moov") {

                moov = await readBytes(file, offset, Math.min(size, 16 * 1024 * 1024));
                break;
            }

            offset += size;
        }

        if (!moov) return true;

        const find = (start, stop, path) => {

            let range = { start, stop };

            for (const type of path) {

                const atom = atoms(moov, range.start, range.stop).find(item => item.type === type);

                if (!atom) return null;

                // The meta atom has a version and flags before its children.
                range = { start: atom.start + (type === "meta" ? 4 : 0), stop: atom.stop };
            }

            return range;
        };

        const mvhd = find(8, moov.length, ["mvhd"]);

        if (mvhd) {

            const version = moov[mvhd.start];
            const timescale = readUint32(moov, mvhd.start + (version === 1 ? 20 : 12));
            const duration = version === 1
                ? readUint32(moov, mvhd.start + 24) * 4294967296 + readUint32(moov, mvhd.start + 28)
                : readUint32(moov, mvhd.start + 16);

            if (timescale) tags.duration = duration / timescale;
        }

        const ilst = find(8, moov.length, ["udta", "meta", "ilst"]);

        if (!ilst) return true;

        const names = {
            "\u00A9nam": "title",
            "\u00A9ART": "artist",
            "aART": "albumArtist",
            "\u00A9alb": "album",
            "\u00A9gen": "genre",
            "\u00A9day": "year"
        };

        for (const item of atoms(moov, ilst.start, ilst.stop)) {

            // The type is read as Latin-1, so © (0xA9) reads as \u00A9.
            const data = atoms(moov, item.start, item.stop).find(atom => atom.type === "data");

            if (!data) continue;

            const value = moov.subarray(data.start + 8, data.stop);

            if (names[item.type]) {
                tags[names[item.type]] ||= cleanText(utf8.decode(value));
            }
            else if (item.type === "tmpo" && value.length >= 2) {
                tags.bpm ||= String((value[0] << 8) | value[1]);
            }
            else if (item.type === "trkn" && value.length >= 4) {
                tags.trackNumber ||= String((value[2] << 8) | value[3]);
            }
            else if (item.type === "gnre" && value.length >= 2) {
                tags.genre ||= GENRES[((value[0] << 8) | value[1]) - 1] || "";
            }
        }

        return true;
    };

    return { readMp4 };
})();
