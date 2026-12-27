/**
 * Continua's core, under window.Continua:
 *
 * - Continua.Events and Continua.Requests, its messages on Ren's message bus: that something, such as the
 *   library, an analysis, the queue or the player's state, has changed; and to open a window.
 * - Continua.Store, the browser's IndexedDB database it keeps everything in, so that nothing is
 *   worked out twice: the music folders (their handles), the tracks' tags, their analyses (beats,
 *   downbeats, phrases, mix points and waveform), the playlists, the test cases and the settings.
 * - Continua.Tags, which reads the title, artist, album, genre, BPM and so on from MP3 (ID3), M4A
 *   (MP4), FLAC and Ogg files.
 * - Continua.Library, the music folders on this computer, and the tracks found in them, which it
 *   reads with the File System Access API (or, where the browser hasn't got it, from folders
 *   chosen each visit), and the background analysis of the tracks.
 *
 * The audio files never leave this computer: they're read by the browser, from the folders the
 * user chooses, and analysed on a worker.
 */
(() => {

    "use strict";

    const Continua = window.Continua = window.Continua || {};

    // The analysis worker's script, found from this one's URL (in bundles/), as Continua may be served
    // from a folder of a site.
    const WORKER_URL = new URL("../js/continua/continua-analysis-worker.js", document.currentScript.src).href;

    // -------------------------------------------------------------------------------------------
    // Messages
    // -------------------------------------------------------------------------------------------

    // The parts of the page tell each other what's happened with events, and ask for windows with requests,
    // on Ren's message bus, so that they needn't know of each other.  What needs an answer, or to be done
    // in order, is called directly.

    // The tracks or folders have changed; the music folders have been read; a track has been analysed (or its analysis corrected);
    // the background analysis has moved on, as its status says; the queue has changed; the
    // playlists have changed; the player has started, stopped, paused or begun a mix; the test
    // cases have changed; a test case has been run, or is waiting to be; the waveforms are to be drawn taller or
    // shorter; dark mode has been turned on or off.
    const EVENTS = {
        continuaLibraryChanged: Ren.MessageBus.createMessageType([]),
        continuaFoldersRead: Ren.MessageBus.createMessageType([]),
        continuaTrackAnalysed: Ren.MessageBus.createMessageType(["trackId"]),
        continuaAnalysisProgress: Ren.MessageBus.createMessageType(["status"]),
        continuaQueueChanged: Ren.MessageBus.createMessageType([]),
        continuaPlaylistsChanged: Ren.MessageBus.createMessageType([]),
        continuaPlayerChanged: Ren.MessageBus.createMessageType([]),
        continuaTestCasesChanged: Ren.MessageBus.createMessageType([]),
        continuaTestResultsChanged: Ren.MessageBus.createMessageType([]),
        continuaWaveformHeightChanged: Ren.MessageBus.createMessageType([]),
        continuaDarkModeChanged: Ren.MessageBus.createMessageType([])
    };

    // The Analysis window, for a track; the Test cases window.
    const REQUESTS = {
        continuaAnalysisWindow: Ren.MessageBus.createMessageType(["trackId"]),
        continuaTestCasesWindow: Ren.MessageBus.createMessageType([])
    };

    Object.assign(Ren.Messages.Events, EVENTS);
    Object.assign(Ren.Messages.Requests, REQUESTS);
    Ren.MessageBus.populateMessageNames(EVENTS);
    Ren.MessageBus.populateMessageNames(REQUESTS);

    Continua.Events = Ren.Messages.Events;
    Continua.Requests = Ren.Messages.Requests;

    // -------------------------------------------------------------------------------------------
    // Store
    // -------------------------------------------------------------------------------------------

    Continua.Store = (() => {

        const DATABASE_NAME = "Continua";
        const DATABASE_VERSION = 1;

        let opening = null;

        const open = () => {

            opening ??= new Promise((resolve, reject) => {

                const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

                request.onupgradeneeded = () => {

                    const db = request.result;

                    db.createObjectStore("folders", { keyPath: "id", autoIncrement: true });
                    db.createObjectStore("tracks", { keyPath: "id" });
                    db.createObjectStore("analyses", { keyPath: "trackId" });
                    db.createObjectStore("playlists", { keyPath: "id", autoIncrement: true });
                    db.createObjectStore("testCases", { keyPath: "trackId" });
                    db.createObjectStore("settings", { keyPath: "key" });
                };

                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });

            return opening;
        };

        const run = async (storeName, mode, action) => {

            const db = await open();

            return new Promise((resolve, reject) => {

                const transaction = db.transaction(storeName, mode);
                const request = action(transaction.objectStore(storeName));

                transaction.oncomplete = () => resolve(request?.result);
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error);
            });
        };

        const get = (storeName, key) => run(storeName, "readonly", store => store.get(key));
        const getAll = (storeName) => run(storeName, "readonly", store => store.getAll());
        const getAllKeys = (storeName) => run(storeName, "readonly", store => store.getAllKeys());
        const put = (storeName, value) => run(storeName, "readwrite", store => store.put(value));
        const remove = (storeName, key) => run(storeName, "readwrite", store => store.delete(key));

        // Puts many values in one transaction.
        const putAll = (storeName, values) => run(storeName, "readwrite", store => {

            values.forEach(value => store.put(value));

            return null;
        });

        // Deletes many keys in one transaction.
        const removeAll = (storeName, keys) => run(storeName, "readwrite", store => {

            keys.forEach(key => store.delete(key));

            return null;
        });

        const getSetting = async (key, defaultValue) => {

            const entry = await get("settings", key);

            return entry === undefined ? defaultValue : entry.value;
        };

        const setSetting = (key, value) => put("settings", { key, value });

        return { get, getAll, getAllKeys, put, putAll, remove, removeAll, getSetting, setSetting };
    })();

    // -------------------------------------------------------------------------------------------
    // Tags
    // -------------------------------------------------------------------------------------------

    Continua.Tags = (() => {

        // The ID3v1 genres, by number, for ID3v2 genres such as "(17)" and MP4's gnre.
        const GENRES = ("Blues,Classic Rock,Country,Dance,Disco,Funk,Grunge,Hip-Hop,Jazz,Metal,New Age," +
            "Oldies,Other,Pop,R&B,Rap,Reggae,Rock,Techno,Industrial,Alternative,Ska,Death Metal,Pranks," +
            "Soundtrack,Euro-Techno,Ambient,Trip-Hop,Vocal,Jazz+Funk,Fusion,Trance,Classical,Instrumental," +
            "Acid,House,Game,Sound Clip,Gospel,Noise,Alternative Rock,Bass,Soul,Punk,Space,Meditative," +
            "Instrumental Pop,Instrumental Rock,Ethnic,Gothic,Darkwave,Techno-Industrial,Electronic," +
            "Pop-Folk,Eurodance,Dream,Southern Rock,Comedy,Cult,Gangsta,Top 40,Christian Rap,Pop/Funk," +
            "Jungle,Native American,Cabaret,New Wave,Psychedelic,Rave,Showtunes,Trailer,Lo-Fi,Tribal," +
            "Acid Punk,Acid Jazz,Polka,Retro,Musical,Rock & Roll,Hard Rock").split(",");

        const readBytes = async (file, start, length) =>
            new Uint8Array(await file.slice(start, start + length).arrayBuffer());

        const latin1 = (bytes) => {

            let text = "";

            for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);

            return text;
        };

        const utf8 = new TextDecoder("utf-8");

        const cleanText = (text) => (text || "").replace(/\0+$/g, "").replace(/\0/g, " / ").trim();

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

        // ---- ID3v2 ----

        const decodeId3Text = (bytes) => {

            if (bytes.length === 0) return "";

            const encoding = bytes[0];
            const body = bytes.subarray(1);

            if (encoding === 0) return cleanText(latin1(body));

            if (encoding === 3) return cleanText(utf8.decode(body));

            if (encoding === 1 || encoding === 2) {

                let littleEndian = encoding === 1;
                let start = 0;

                if (body.length >= 2 && body[0] === 0xFF && body[1] === 0xFE) { littleEndian = true; start = 2; }
                else if (body.length >= 2 && body[0] === 0xFE && body[1] === 0xFF) { littleEndian = false; start = 2; }

                let text = "";

                for (let i = start; i + 1 < body.length; i += 2) {

                    const code = littleEndian ? body[i] | (body[i + 1] << 8) : (body[i] << 8) | body[i + 1];

                    // A BOM in the middle starts another string of a multi-valued frame.
                    if (code === 0xFEFF) continue;

                    text += String.fromCharCode(code);
                }

                return cleanText(text);
            }

            return "";
        };

        const synchsafe = (bytes, offset) =>
            (bytes[offset] << 21) | (bytes[offset + 1] << 14) | (bytes[offset + 2] << 7) | bytes[offset + 3];

        const readId3v2 = async (file, tags) => {

            const header = await readBytes(file, 0, 10);

            if (latin1(header.subarray(0, 3)) !== "ID3") return false;

            const version = header[3];
            const size = synchsafe(header, 6);
            const bytes = await readBytes(file, 10, Math.min(size, 4 * 1024 * 1024));

            const frameNames = version === 2
                ? { TT2: "title", TP1: "artist", TP2: "albumArtist", TAL: "album", TCO: "genre", TBP: "bpm", TRK: "trackNumber", TYE: "year" }
                : { TIT2: "title", TPE1: "artist", TPE2: "albumArtist", TALB: "album", TCON: "genre", TBPM: "bpm", TRCK: "trackNumber", TYER: "year", TDRC: "year" };

            const idLength = version === 2 ? 3 : 4;
            const headerLength = version === 2 ? 6 : 10;

            let offset = 0;

            // An extended header is skipped.
            if (version >= 3 && (header[5] & 0x40)) {

                offset = version === 4 ? synchsafe(bytes, 0) : ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) + 4;
            }

            while (offset + headerLength <= bytes.length) {

                const id = latin1(bytes.subarray(offset, offset + idLength));

                if (!/^[A-Z0-9]+$/.test(id)) break;

                const frameSize = version === 2
                    ? (bytes[offset + 3] << 16) | (bytes[offset + 4] << 8) | bytes[offset + 5]
                    : version === 4
                        ? synchsafe(bytes, offset + 4)
                        : ((bytes[offset + 4] << 24) | (bytes[offset + 5] << 16) | (bytes[offset + 6] << 8) | bytes[offset + 7]) >>> 0;

                const start = offset + headerLength;

                if (frameSize <= 0 || start + frameSize > bytes.length) break;

                const name = frameNames[id];

                if (name && !tags[name]) tags[name] = decodeId3Text(bytes.subarray(start, start + frameSize));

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

        // ---- MP4 ----

        const readUint32 = (bytes, offset) =>
            ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;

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

                if (size === 1) size = readUint32(header, 12) + readUint32(header, 8) * 4294967296;
                else if (size === 0) size = file.size - offset;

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

            const names = { "\u00A9nam": "title", "\u00A9ART": "artist", "aART": "albumArtist", "\u00A9alb": "album", "\u00A9gen": "genre", "\u00A9day": "year" };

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

        // ---- Vorbis comments (FLAC and Ogg) ----

        const readVorbisComments = (bytes, offset, tags) => {

            const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

            if (offset + 4 > bytes.length) return;

            const vendorLength = view.getUint32(offset, true);

            offset += 4 + vendorLength;

            if (offset + 4 > bytes.length) return;

            const count = view.getUint32(offset, true);

            offset += 4;

            const names = { TITLE: "title", ARTIST: "artist", ALBUMARTIST: "albumArtist", ALBUM: "album", GENRE: "genre", BPM: "bpm", TEMPO: "bpm", TRACKNUMBER: "trackNumber", DATE: "year" };

            for (let i = 0; i < count && offset + 4 <= bytes.length; i++) {

                const length = view.getUint32(offset, true);

                offset += 4;

                const comment = utf8.decode(bytes.subarray(offset, Math.min(bytes.length, offset + length)));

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

                    const sampleRate = (bytes[start + 10] << 12) | (bytes[start + 11] << 4) | (bytes[start + 12] >> 4);
                    const totalSamples = (bytes[start + 13] & 0x0F) * 4294967296 + readUint32(bytes, start + 14);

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

                if (extension === "flac") await readFlac(file, tags);
                else if (extension === "ogg" || extension === "oga" || extension === "opus") await readOgg(file, tags);
                else if (["m4a", "mp4", "aac", "alac", "m4b"].includes(extension) && await readMp4(file, tags)) { /* read */ }
                else {

                    await readId3v2(file, tags);
                    await readId3v1(file, tags);
                }
            }
            catch (error) {

                console.warn("Continua couldn't read the tags of " + path, error);
            }

            const parts = path.split("/");
            const fileName = parts[parts.length - 1].replace(/\.[^.]+$/, "");

            return {
                title: tags.title || fileName.replace(/^\d+[-. ]+/, ""),
                artist: tags.artist || tags.albumArtist || (parts.length >= 3 ? parts[parts.length - 3] : ""),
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

    // -------------------------------------------------------------------------------------------
    // Library
    // -------------------------------------------------------------------------------------------

    Continua.Library = (() => {

        const AUDIO_EXTENSIONS = ["mp3", "m4a", "mp4", "aac", "flac", "wav", "ogg", "oga", "opus", "webm", "m4b", "aif", "aiff"];

        // The tracks, by id (folderId:path), as stored.
        const tracks = new Map();

        // Where each track's file is this visit: its FileSystemFileHandle, or a File chosen
        // through the folder input.
        const fileSources = new Map();

        let folders = [];

        // The folders whose handles need the user's permission again before they can be read.
        let foldersNeedingPermission = [];

        let isScanning = false;

        const isAudioFile = (name) => AUDIO_EXTENSIONS.includes(name.split(".").pop().toLowerCase());

        const getTrack = (trackId) => tracks.get(trackId) || null;

        const getTracks = () => Array.from(tracks.values());

        const getFolders = () => folders;

        const getFoldersNeedingPermission = () => foldersNeedingPermission;

        /**
         * Gets a value indicating whether the track's file can be read this visit.
         */
        const isAvailable = (trackId) => fileSources.has(trackId);

        const getFile = async (trackId) => {

            const source = fileSources.get(trackId);

            if (!source) throw new Error("This track's folder isn't connected.  Add the folder again to play it.");

            return source instanceof File ? source : source.getFile();
        };

        const getStamp = (file) => file.size + ":" + file.lastModified;

        // Gets a value indicating whether the browser can keep folders between visits.
        const canKeepFolders = () => typeof window.showDirectoryPicker === "function";

        // Notified at most every 300 ms, as a scan adds tracks quickly.
        const notifyChanged = (() => {

                let timer = null;

                return () => {

                    clearTimeout(timer);
                    timer = setTimeout(() => Continua.Events.continuaLibraryChanged.notify(), 300);
                };
            })();

        /**
         * Adds a track found in a folder, reading its tags if it's new or its file has changed.
         */
        const addFoundTrack = async (folder, path, file, source, found, changed) => {

            const id = folder.id + ":" + path;
            const stamp = getStamp(file);

            found.add(id);
            fileSources.set(id, source);

            const existing = tracks.get(id);

            if (existing && existing.stamp === stamp) return;

            const tags = await Continua.Tags.read(file, path);

            const track = {
                ...existing,
                ...tags,
                id,
                folderId: folder.id,
                path,
                stamp,
                addedOn: existing?.addedOn || Date.now(),

                // The analysis is redone for a changed file.
                analysedVersion: existing && existing.stamp === stamp ? existing.analysedVersion : null,
                bpm: existing && existing.stamp === stamp ? existing.bpm : null,
                duration: tags.duration || (existing && existing.stamp === stamp ? existing.duration : null)
            };

            tracks.set(id, track);
            changed.push(track);

            if (changed.length >= 50) {

                await Continua.Store.putAll("tracks", changed.splice(0));
                notifyChanged();
            }
        };

        const scanDirectory = async (folder, directory, prefix, found, changed) => {

            for await (const entry of directory.values()) {

                const path = prefix + entry.name;

                if (entry.kind === "directory") {

                    await scanDirectory(folder, entry, path + "/", found, changed);
                }
                else if (isAudioFile(entry.name)) {

                    try {

                        await addFoundTrack(folder, path, await entry.getFile(), entry, found, changed);
                    }
                    catch (error) {

                        console.warn("Continua couldn't read " + path, error);
                    }
                }
            }
        };

        /**
         * Takes out of the library those of the folder's tracks that weren't found in it.
         */
        const removeMissing = async (folder, found) => {

            const missingTracks = getTracks().filter(track => track.folderId === folder.id && !found.has(track.id));
            const missing = missingTracks.map(track => track.id);

            await Continua.Playlists.rememberTracks(missingTracks);
            missing.forEach(id => tracks.delete(id));

            if (missing.length) {

                await Continua.Store.removeAll("tracks", missing);
                await Continua.Store.removeAll("analyses", missing);
            }
        };

        const scanFolder = async (folder) => {

            const found = new Set();
            const changed = [];

            Continua.Events.continuaAnalysisProgress.notify({ text: "Reading " + folder.name + "…" });

            await scanDirectory(folder, folder.handle, "", found, changed);
            await Continua.Store.putAll("tracks", changed);
            await removeMissing(folder, found);
        };

        /**
         * Reads every connected folder again, for tracks added, changed or removed.
         */
        const rescan = async () => {

            if (isScanning) return;

            isScanning = true;

            try {

                for (const folder of folders) {

                    if (!folder.handle) continue;

                    const permission = await folder.handle.queryPermission({ mode: "read" });

                    if (permission === "granted") await scanFolder(folder);
                }
            }
            finally {

                finishReading();
            }
        };

        /**
         * Asks for permission to read the folders again, which the browser only allows in
         * answer to a click, and reads those it's given.
         */
        const reconnect = async () => {

            for (const folder of foldersNeedingPermission.slice()) {

                if (await folder.handle.requestPermission({ mode: "read" }) === "granted") {

                    foldersNeedingPermission = foldersNeedingPermission.filter(item => item !== folder);
                }
            }

            notifyChanged();
            await rescan();
        };

        /**
         * Gets a value indicating whether a track is gone from the library, or is in an imported folder that
         * hasn't been chosen here.
         */
        const isLost = (trackId) => {

            if (isAvailable(trackId)) return false;

            const track = tracks.get(trackId);

            return !track || !folders.find(folder => folder.id === track.folderId)?.handle;
        };

        /**
         * Makes a function that finds a lost track among those that can be played.  A folder taken out of the
         * library and added again is a new one, as is one added by way of the folder it's in, so its tracks
         * have new ids.
         *
         * The function takes the track's old id, its title, artist, duration and stamp as far as they're known,
         * and optionally whether a track may be chosen.  It goes by its being the same file, or else by the
         * path, or else by artist and title, in each case checking the duration.  With only the path to go by, it must be the only track with it.
         */
        const createTrackFinder = () => {

            const byFileName = new Map();
            const byTitle = new Map();

            const addTo = (map, key, track) => {

                if (map.has(key)) map.get(key).push(track);
                else map.set(key, [track]);
            };

            for (const track of tracks.values()) {

                if (!isAvailable(track.id)) continue;

                addTo(byFileName, track.path.split("/").pop(), track);
                addTo(byTitle, track.title, track);
            }

            return (lostId, details, isAllowed = () => true) => {

                // A track's id is its folder's and then its path in the folder.
                const path = lostId.slice(lostId.indexOf(":") + 1);

                const isPossible = (track) => isAllowed(track) &&
                    (!track.duration || !details?.duration || Math.abs(track.duration - details.duration) < 2);

                const sameName = (byFileName.get(path.split("/").pop()) || []).filter(isPossible);
                const sameFile = details?.stamp && sameName.find(track => track.stamp === details.stamp);

                if (sameFile) return sameFile;

                const samePath = sameName.filter(track => track.path === path);
                const partlySamePath = sameName.filter(track => path.endsWith("/" + track.path) || track.path.endsWith("/" + path));
                const matches = samePath.length ? samePath : partlySamePath;

                if (!details) return matches.length === 1 ? matches[0] : null;

                return matches[0] || (details.title && byTitle.get(details.title) || [])
                    .find(track => isPossible(track) && (track.artist || "") === (details.artist || "")) || null;
            };
        };

        // Once folders have been read: the test cases and playlists then find their tracks again, and any new
        // tracks are analysed.
        const finishReading = () => {

            isScanning = false;
            notifyChanged();
            Continua.Events.continuaFoldersRead.notify();
        };

        const hasFile = async (directory, path) => {

            const names = path.split("/");
            const fileName = names.pop();

            try {

                for (const name of names) directory = await directory.getDirectoryHandle(name);

                await directory.getFileHandle(fileName);

                return true;
            }
            catch {

                return false;
            }
        };

        /**
         * Finds the imported folder (see Continua.LibraryImport) that a folder the user has chosen is, by
         * whether it has at least half of a sample of its tracks, whatever its name.
         */
        const findImportedFolder = async (handle) => {

            const SAMPLE_SIZE = 20;

            for (const folder of folders) {

                if (folder.handle) continue;

                const folderTracks = getTracks().filter(track => track.folderId === folder.id);
                const step = Math.max(1, folderTracks.length / SAMPLE_SIZE);

                let checked = 0;
                let found = 0;

                for (let i = 0; i < folderTracks.length; i += step) {

                    checked++;

                    if (await hasFile(handle, folderTracks[Math.floor(i)].path)) found++;
                }

                if (checked && found * 2 >= checked) return folder;
            }

            return null;
        };

        /**
         * Gets a value indicating whether the folder was imported, and has yet to be chosen here.
         */
        const isWaitingToBeChosen = (folder) => !folder.handle && canKeepFolders();

        /**
         * Asks the user for a folder of music, and adds it to the library, or connects it to the imported
         * folder it is.
         */
        const addFolder = async () => {

            if (canKeepFolders()) {

                let handle;

                try {

                    handle = await window.showDirectoryPicker({ id: "continua-music", mode: "read" });
                }
                catch (error) {

                    // Cancelled.
                    if (error.name === "AbortError") return;

                    throw error;
                }

                // The same folder added again is read again instead.
                for (const folder of folders) {

                    if (folder.handle && await folder.handle.isSameEntry(handle)) {

                        await rescan();
                        return;
                    }
                }

                let folder = await findImportedFolder(handle);

                if (folder) {

                    folder.name = handle.name;
                    folder.handle = handle;
                    await Continua.Store.put("folders", folder);
                }
                else {

                    folder = { name: handle.name, handle };
                    folder.id = await Continua.Store.put("folders", folder);
                    folders.push(folder);
                }

                isScanning = true;

                try {

                    await scanFolder(folder);
                }
                finally {

                    finishReading();
                }

                return;
            }

            // Without the File System Access API, the folder is chosen through a file input, and
            // its files can only be read this visit.
            const input = document.createElement("input");

            input.type = "file";
            input.webkitdirectory = true;
            input.multiple = true;

            input.addEventListener("change", async () => {

                const files = Array.from(input.files).filter(file => isAudioFile(file.name));

                if (files.length === 0) return;

                const name = (files[0].webkitRelativePath || files[0].name).split("/")[0];
                let folder = folders.find(item => !item.handle && item.name === name);

                if (!folder) {

                    folder = { name, handle: null };
                    folder.id = await Continua.Store.put("folders", folder);
                    folders.push(folder);
                }

                const found = new Set();
                const changed = [];

                for (const file of files) {

                    const path = (file.webkitRelativePath || file.name).split("/").slice(1).join("/") || file.name;

                    await addFoundTrack(folder, path, file, file, found, changed);
                }

                await Continua.Store.putAll("tracks", changed);
                await removeMissing(folder, found);

                finishReading();
            });

            input.click();
        };

        /**
         * Takes a folder, and its tracks, out of the library.
         */
        const removeFolder = async (folderId) => {

            folders = folders.filter(folder => folder.id !== folderId);
            foldersNeedingPermission = foldersNeedingPermission.filter(folder => folder.id !== folderId);

            const folderTracks = getTracks().filter(track => track.folderId === folderId);
            const ids = folderTracks.map(track => track.id);

            await Continua.Playlists.rememberTracks(folderTracks);
            ids.forEach(id => { tracks.delete(id); fileSources.delete(id); });

            await Continua.Store.remove("folders", folderId);
            await Continua.Store.removeAll("tracks", ids);
            await Continua.Store.removeAll("analyses", ids);

            notifyChanged();
        };

        /**
         * Updates a track's stored details, such as its BPM once it's been analysed.
         */
        const updateTrack = async (trackId, changes) => {

            const track = tracks.get(trackId);

            if (!track) return;

            Object.assign(track, changes);
            await Continua.Store.put("tracks", track);
            notifyChanged();
        };

        /**
         * Loads the library as it was stored, and then reads the folders it can for changes.
         */
        const load = async () => {

            folders = await Continua.Store.getAll("folders");

            for (const track of await Continua.Store.getAll("tracks")) tracks.set(track.id, track);

            foldersNeedingPermission = [];

            for (const folder of folders) {

                if (folder.handle && await folder.handle.queryPermission({ mode: "read" }) !== "granted") {

                    foldersNeedingPermission.push(folder);
                }
            }

            Continua.Events.continuaLibraryChanged.notify();

            await rescan();
        };

        return {
            load,
            rescan,
            reconnect,
            addFolder,
            removeFolder,
            updateTrack,
            getTrack,
            getTracks,
            getFolders,
            getFoldersNeedingPermission,
            getFile,
            isAvailable,
            isLost,
            createTrackFinder,
            isWaitingToBeChosen,
            canKeepFolders
        };
    })();

    // -------------------------------------------------------------------------------------------
    // Decoding
    // -------------------------------------------------------------------------------------------

    /**
     * Decodes tracks into AudioBuffers, at 44.1 kHz (the rate both the analysis and the player
     * work at), keeping the few most recently used, as each is tens of megabytes.
     */
    Continua.Decoder = (() => {

        const CACHE_SIZE = 4;

        const cache = new Map();
        const decoding = new Map();

        let context = null;

        // Decoding works on a context that hasn't been allowed to play yet, so one is made for
        // it at once, at the rate the player uses (see Continua.Player).
        const getContext = () => {

            context ??= Continua.Player.getContext();

            return context;
        };

        const remember = (trackId, buffer) => {

            cache.delete(trackId);
            cache.set(trackId, buffer);

            while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
        };

        /**
         * Gets the track's audio.  With { keep: false } (for the background analysis), it isn't
         * kept for playing.
         */
        const decode = (trackId, options) => {

            const keep = !options || options.keep !== false;

            if (cache.has(trackId)) {

                const buffer = cache.get(trackId);

                remember(trackId, buffer);

                return Promise.resolve(buffer);
            }

            if (decoding.has(trackId)) return decoding.get(trackId);

            const promise = (async () => {

                try {

                    const file = await Continua.Library.getFile(trackId);
                    const data = await file.arrayBuffer();
                    const buffer = await getContext().decodeAudioData(data);

                    if (keep) remember(trackId, buffer);

                    return buffer;
                }
                finally {

                    decoding.delete(trackId);
                }
            })();

            decoding.set(trackId, promise);

            return promise;
        };

        const isDecoded = (trackId) => cache.has(trackId);

        return { decode, isDecoded };
    })();

    // -------------------------------------------------------------------------------------------
    // Analyser
    // -------------------------------------------------------------------------------------------

    /**
     * Analyses the tracks, on a worker, one at a time: first those asked for (the playing and
     * queued tracks), and then, in the background, the rest of the library.  Each analysis is
     * stored, and isn't redone unless the file changes, the analysis is improved (its VERSION goes
     * up) or it's asked to be.
     */
    Continua.Analyser = (() => {

        // The analysis's version, which must match continua-analysis.js's VERSION.  The page
        // doesn't load that script, so it's repeated here.
        const VERSION = 15;

        let worker = null;
        let nextId = 1;
        const pending = new Map();

        // The tracks asked for, in order, ahead of the background analysis.
        const priority = [];

        // Cached analyses, by track id.
        const analyses = new Map();

        let isRunning = false;
        let isBackgroundEnabled = true;
        let currentTrackId = null;

        const getWorker = () => {

            if (!worker) {

                worker = new Worker(WORKER_URL);

                worker.onmessage = (event) => {

                    const { id, progress, result, error } = event.data;
                    const job = pending.get(id);

                    if (!job) return;

                    if (progress !== undefined) {

                        job.onProgress?.(progress);
                        return;
                    }

                    pending.delete(id);

                    if (error) job.reject(new Error(error));
                    else job.resolve(result);
                };
            }

            return worker;
        };

        const runOnWorker = (buffer, tagBpm, onProgress) => new Promise((resolve, reject) => {

            const id = nextId++;

            // Copies, as the decoded buffer may be playing.
            const left = buffer.getChannelData(0).slice();
            const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1).slice() : null;

            pending.set(id, { resolve, reject, onProgress });

            getWorker().postMessage({ id, left, right, tagBpm }, right ? [left.buffer, right.buffer] : [left.buffer]);
        });

        /**
         * Gets the track's stored analysis, if it has a current one.
         */
        const getAnalysis = async (trackId) => {

            if (analyses.has(trackId)) return analyses.get(trackId);

            const track = Continua.Library.getTrack(trackId);
            const analysis = await Continua.Store.get("analyses", trackId);

            if (!analysis || !track || analysis.stamp !== track.stamp || (analysis.version !== VERSION && !analysis.corrected)) return null;

            analyses.set(trackId, analysis);

            return analysis;
        };

        // The analysis already worked out, without waiting for the store.
        const getCachedAnalysis = (trackId) => analyses.get(trackId) || null;

        const needsAnalysis = (track) => track.analysedVersion !== VERSION && !track.analysisFailed;

        const store = async (trackId, analysis) => {

            const track = Continua.Library.getTrack(trackId);

            analysis.trackId = trackId;
            analysis.stamp = track?.stamp;

            analyses.set(trackId, analysis);
            await Continua.Store.put("analyses", analysis);

            await Continua.Library.updateTrack(trackId, {
                analysedVersion: analysis.version,
                bpm: analysis.bpm,
                duration: analysis.duration,
                canMix: !!(analysis.mixIn && analysis.mixOut),
                analysisFailed: !analysis.beats.length
            });

            Continua.Events.continuaTrackAnalysed.notify(trackId);
        };

        /**
         * Analyses the track now, whether or not it has been already, and stores the analysis.
         */
        const analyseNow = async (trackId, onProgress, keepAudio) => {

            const track = Continua.Library.getTrack(trackId);
            const buffer = await Continua.Decoder.decode(trackId, { keep: keepAudio !== false });

            onProgress?.(0);

            const analysis = await runOnWorker(buffer, track?.tagBpm || null, onProgress);

            await store(trackId, analysis);

            return analysis;
        };

        // The jobs asked for and not yet done, by track id, each with the promise of its analysis.
        const requested = new Map();

        /**
         * Gets the track's analysis, analysing it first (ahead of the background analysis) if
         * it hasn't been.
         */
        const ensure = async (trackId) => {

            const existing = await getAnalysis(trackId);

            if (existing) return existing;

            if (!requested.has(trackId)) {

                let resolve;
                let reject;

                const promise = new Promise((res, rej) => { resolve = res; reject = rej; });

                requested.set(trackId, { promise, resolve, reject });
                priority.push(trackId);
                start();
            }

            return requested.get(trackId).promise;
        };

        const status = (text, fraction) => Continua.Events.continuaAnalysisProgress.notify({ text, fraction, trackId: currentTrackId });

        const takeNextTrackId = () => {

            while (priority.length) {

                const trackId = priority.shift();

                if (Continua.Library.isAvailable(trackId)) return trackId;

                requested.get(trackId)?.reject(new Error("This track's folder isn't connected."));
                requested.delete(trackId);
            }

            if (!isBackgroundEnabled) return null;

            const next = Continua.Library.getTracks().find(track => needsAnalysis(track) && Continua.Library.isAvailable(track.id));

            return next ? next.id : null;
        };

        /**
         * Starts working through the tracks to analyse, if it isn't already.
         */
        const start = async () => {

            if (isRunning) return;

            isRunning = true;

            try {

                while (true) {

                    const isAskedFor = priority.length > 0;
                    const trackId = takeNextTrackId();

                    if (!trackId) break;

                    currentTrackId = trackId;

                    const track = Continua.Library.getTrack(trackId);
                    const remaining = Continua.Library.getTracks().filter(needsAnalysis).length;
                    const label = "Analysing " + (track?.title || "track") + (remaining > 1 ? " (" + remaining + " to go)" : "");

                    try {

                        const existing = await getAnalysis(trackId);
                        const analysis = existing || await analyseNow(trackId, (fraction) => status(label, fraction), isAskedFor);

                        // One corrected by hand is kept though it's from an older version, so it's done too: it would
                        // be the next to analyse for ever otherwise, and those after it would never be reached.
                        if (existing && needsAnalysis(track)) await Continua.Library.updateTrack(trackId, { analysedVersion: VERSION });

                        requested.get(trackId)?.resolve(analysis);
                    }
                    catch (error) {

                        console.warn("Continua couldn't analyse " + (track?.path || trackId), error);

                        await Continua.Library.updateTrack(trackId, { analysisFailed: true });

                        requested.get(trackId)?.reject(error);
                    }

                    requested.delete(trackId);

                    // A breath between tracks, so that the page stays responsive.
                    await new Promise(resolve => setTimeout(resolve, 50));
                }
            }
            finally {

                isRunning = false;
                currentTrackId = null;
                status("", null);
            }
        };

        /**
         * Analyses the track again, from scratch, throwing away any corrections.
         */
        const reanalyse = async (trackId, onProgress) => {

            analyses.delete(trackId);

            return analyseNow(trackId, onProgress);
        };

        /**
         * Stores an analysis corrected by hand, which is kept even when the analysis improves.
         */
        const saveCorrected = async (trackId, analysis) => {

            analysis.corrected = true;
            await store(trackId, analysis);
        };

        const setBackgroundEnabled = (enabled) => {

            isBackgroundEnabled = enabled;
            Continua.Store.setSetting("backgroundAnalysis", enabled);

            if (enabled) start();
        };

        const isBackgroundAnalysisEnabled = () => isBackgroundEnabled;

        const load = async () => {

            isBackgroundEnabled = await Continua.Store.getSetting("backgroundAnalysis", true);
        };

        Continua.Events.continuaFoldersRead.handle(() => start());

        return {
            VERSION,
            load,
            ensure,
            getAnalysis,
            getCachedAnalysis,
            reanalyse,
            analyseNow,
            saveCorrected,
            setBackgroundEnabled,
            isBackgroundAnalysisEnabled
        };
    })();

    // -------------------------------------------------------------------------------------------
    // Playlists
    // -------------------------------------------------------------------------------------------

    Continua.Playlists = (() => {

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

        const rename = (id, name) => { const playlist = get(id); if (playlist) { playlist.name = name; save(playlist); } };

        const addTracks = (id, trackIds) => {

            const playlist = get(id);

            if (!playlist) return;

            playlist.trackIds.push(...trackIds);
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
         * Keeps what tracks being taken out of the library are with the playlists they're in (as lostTracks, by
         * id), to find them by if they're added again.
         */
        const rememberTracks = async (tracks) => {

            const removed = new Map(tracks.map(track => [track.id, track]));

            for (const playlist of playlists) {

                const lost = playlist.trackIds.filter(trackId => removed.has(trackId));

                if (!lost.length) continue;

                playlist.lostTracks ??= {};

                for (const trackId of lost) {

                    const { title, artist, duration, stamp } = removed.get(trackId);

                    playlist.lostTracks[trackId] = { title, artist, duration, stamp };
                }

                await Continua.Store.put("playlists", playlist);
            }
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

                    find ??= Continua.Library.createTrackFinder();

                    const track = find(trackId, playlist.lostTracks?.[trackId] || Continua.Library.getTrack(trackId));

                    if (track) moved.set(trackId, track.id);
                }

                if (!moved.size) continue;

                playlist.trackIds = playlist.trackIds.map(trackId => moved.get(trackId) || trackId);

                if (playlist.lostTracks) for (const trackId of moved.keys()) delete playlist.lostTracks[trackId];

                await Continua.Store.put("playlists", playlist);
                isAnyMoved = true;
            }

            if (isAnyMoved) changed();
        };

        Continua.Events.continuaFoldersRead.handle(() => relink().catch(error => console.error(error)));

        return { load, getAll, get, create, rename, addTracks, removeTrackAt, moveTrack, remove, rememberTracks };
    })();

    // -------------------------------------------------------------------------------------------
    // Test cases
    // -------------------------------------------------------------------------------------------

    /**
     * The test cases: tracks whose beats, downbeats, phrases and mix points have been checked (and
     * corrected) by ear, kept with what they should be, against which the analysis is tested.
     * They can be exported to a file, and imported on another computer, where they're matched to
     * its tracks by artist, title and duration.
     *
     * A test case can be marked as verified (its verifiedOn is when, or null): the whole track has
     * been listened to with the corrected beats, and they're right.
     */
    Continua.TestCases = (() => {

        // A beat found within this of where it should be is right: the 3 slices of BeatMap's
        // tests.
        const BEAT_TOLERANCE = 3 * 512 / 44100;

        // How far out the BPM may be.  Steady tracks corrected by hand differ by a little over 0.01
        // from the tempo of their own beats.
        const BPM_TOLERANCE = 0.02;

        // Where a mix point other than the expected one is still valid (see checkMixPoint), in beats: the
        // least a mix lasts, one phrase, and how far into the track a mix-in may end, 48 bars.
        const SHORTEST_MIX = 16;
        const LATEST_MIX_IN_END = 192;

        // Where the results are kept, in the settings.
        const RESULTS_SETTING = "testResults";

        // The last result of each test case that's been run, by track id: { savedOn, result, error, found }, where
        // savedOn is when the test case it was for was saved, and found the fresh analysis (or only its mix points,
        // once the page has been reloaded).
        const results = new Map();

        // How many tests run at once, each on its own thread: one is left for the page, and there's a limit as
        // each holds a whole track's audio.
        const MAX_RUNNING = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1));

        // The tests not yet finished, in order, by track id: { promise, resolve }, and the track ids of those
        // being run.
        const waiting = new Map();
        const running = new Set();

        const changed = () => Continua.Events.continuaTestCasesChanged.notify();
        const resultsChanged = () => Continua.Events.continuaTestResultsChanged.notify();

        const getAll = () => Continua.Store.getAll("testCases");

        const expectedFrom = (analysis) => ({
            bpm: analysis.bpm,
            beats: analysis.beats.slice(),
            firstDownbeat: analysis.firstDownbeat,
            // Only if they're not simply every fourth beat (see continua-downbeats.js).
            ...(analysis.downbeats && { downbeats: analysis.downbeats.slice() }),
            phraseStarts: analysis.phraseStarts.slice(),
            mixIn: analysis.mixIn && { beatIndex: analysis.mixIn.beatIndex, time: analysis.mixIn.time, beats: analysis.mixIn.beats },
            mixOut: analysis.mixOut && { beatIndex: analysis.mixOut.beatIndex, time: analysis.mixOut.time, beats: analysis.mixOut.beats }
        });

        const add = async (trackId, analysis) => {

            const track = Continua.Library.getTrack(trackId);
            const expected = expectedFrom(analysis);
            const existing = await Continua.Store.get("testCases", trackId);

            // Still verified only if nothing has changed since it was listened to.
            const isUnchanged = !!existing && JSON.stringify(existing.expected) === JSON.stringify(expected);

            await Continua.Store.put("testCases", {
                trackId,
                title: track?.title || "",
                artist: track?.artist || "",
                duration: analysis.duration,
                savedOn: Date.now(),
                verifiedOn: isUnchanged ? existing.verifiedOn || null : null,
                expected
            });

            changed();
        };

        /**
         * Marks a test case as verified, or no longer so.
         */
        const setVerified = async (trackId, isVerified) => {

            const testCase = await Continua.Store.get("testCases", trackId);

            if (!testCase) return;

            await Continua.Store.put("testCases", { ...testCase, verifiedOn: isVerified ? Date.now() : null });
            changed();
        };

        const remove = async (trackId) => {

            await Continua.Store.remove("testCases", trackId);
            results.delete(trackId);
            changed();
        };

        /**
         * Moves test cases that have lost their tracks to where those are now, if they've been added to the
         * library again, and restores their corrections.
         */
        const relink = async () => {

            const testCases = await getAll();
            const lost = testCases.filter(testCase => Continua.Library.isLost(testCase.trackId));

            if (lost.length) {

                const find = Continua.Library.createTrackFinder();
                const taken = new Set(testCases.map(testCase => testCase.trackId));

                let isAnyMoved = false;

                for (const testCase of lost) {

                    const track = find(testCase.trackId, testCase, (item) => !taken.has(item.id));

                    if (!track) continue;

                    taken.add(track.id);
                    await Continua.Store.put("testCases", { ...testCase, trackId: track.id });
                    await Continua.Store.remove("testCases", testCase.trackId);
                    isAnyMoved = true;
                }

                if (isAnyMoved) changed();
            }

            for (const { trackId } of await getAll()) await restoreCorrections(trackId);
        };

        /**
         * Puts a test case's beats, phrases and mix points back in its track's analysis, if the track has been
         * taken out of the library, which loses its analysis, and added again since the test case was saved.
         * It's only done once for a track (its id is kept as restoredTo), so that analysing it again still
         * throws its corrections away.
         */
        const restoreCorrections = async (trackId) => {

            const testCase = await Continua.Store.get("testCases", trackId);
            const track = Continua.Library.getTrack(trackId);

            if (!testCase?.expected?.beats?.length || !track || testCase.restoredTo === trackId || !(testCase.savedOn < track.addedOn)) return;

            // If it's not been analysed yet, it's done once it has.
            const analysis = await Continua.Analyser.getAnalysis(trackId);

            if (!analysis) return;

            await Continua.Store.put("testCases", { ...testCase, restoredTo: trackId });

            const { expected } = testCase;

            const isNeeded = !analysis.corrected &&
                Math.abs(analysis.duration - testCase.duration) < 2 &&
                JSON.stringify(expectedFrom(analysis)) !== JSON.stringify(expected);

            if (!isNeeded) return;

            const mixPoint = (key) => expected[key] && { ...analysis[key], ...expected[key] };

            // The test case doesn't have which phrases start 8 bars, so they're those the analysis found.
            const eightBarTimes = timesOf(analysis.beats, analysis.eightBarStarts || []);

            const isEightBarStart = (index) => eightBarTimes.some(time => Math.abs(time - expected.beats[index]) <= BEAT_TOLERANCE);

            await Continua.Analyser.saveCorrected(trackId, {
                ...analysis,
                ...expected,
                mixIn: mixPoint("mixIn"),
                mixOut: mixPoint("mixOut"),
                eightBarStarts: expected.phraseStarts.filter(isEightBarStart)
            });
        };

        Continua.Events.continuaTrackAnalysed.handle((trackId) => {

            restoreCorrections(trackId).catch(error => console.error(error));
        });

        // The fraction of the expected times that have one of the actual times near them.
        const matchedFraction = (expected, actual) => {

            if (!expected.length) return actual.length ? 0 : 1;

            let j = 0;
            let matched = 0;

            for (const time of expected) {

                while (j < actual.length - 1 && actual[j + 1] <= time) j++;

                const near = [actual[j], actual[j + 1]].some(value => value !== undefined && Math.abs(value - time) <= BEAT_TOLERANCE);

                if (near) matched++;
            }

            return matched / expected.length;
        };

        const timesOf = (beats, indexes) => indexes.map(index => beats[index]).filter(time => time !== undefined);

        /**
         * Checks a mix point an analysis found.  A track has several places it can be mixed at, so one
         * that differs from the test case's is still valid if, by the test case's own beats and phrases
         * (not the analysis's, which may be wrong), it starts on a phrase start, lasts a phrase or more
         * within the track, and is in a sensible part of it: a mix-in ends within the first 48 bars, and a
         * mix-out starts in the second half, after the mix-in has ended.
         *
         * @param {string} key - "mixIn" or "mixOut".
         * @returns {string|null} "same" as the test case's, "valid" though it differs, or null if it's wrong.
         */
        const checkMixPoint = (expected, actual, key) => {

            const point = actual[key];

            if (!expected[key]) return point ? null : "same";
            if (!point) return null;

            const isNear = (time) => Math.abs(point.time - time) <= BEAT_TOLERANCE;

            if (isNear(expected[key].time)) return "same";

            const start = expected.phraseStarts.find(index => expected.beats[index] !== undefined && isNear(expected.beats[index]));

            if (start === undefined) return null;

            const end = start + point.beats;

            if (point.beats < SHORTEST_MIX || end > expected.beats.length) return null;

            const isWellPlaced = key === "mixIn"
                ? end <= LATEST_MIX_IN_END
                : start >= expected.beats.length / 2 && (!actual.mixIn || point.beatIndex >= actual.mixIn.beatIndex + actual.mixIn.beats);

            return isWellPlaced ? "valid" : null;
        };

        /**
         * Compares an analysis with a test case's expected results.
         */
        const compare = (expected, actual) => {

            const beatsFound = matchedFraction(expected.beats, actual.beats);
            const extraBeats = 1 - matchedFraction(actual.beats, expected.beats);
            const downbeats = matchedFraction(Continua.Downbeats.getTimes(expected), Continua.Downbeats.getTimes(actual));
            const phrases = matchedFraction(timesOf(expected.beats, expected.phraseStarts), timesOf(actual.beats, actual.phraseStarts));

            const result = {
                bpmError: expected.bpm && actual.bpm ? actual.bpm - expected.bpm : null,
                beatsFound,
                extraBeats,
                downbeats,
                phrases,
                mixIn: checkMixPoint(expected, actual, "mixIn"),
                mixOut: checkMixPoint(expected, actual, "mixOut")
            };

            result.passed =
                result.bpmError !== null && Math.abs(result.bpmError) < BPM_TOLERANCE &&
                beatsFound >= 0.95 && extraBeats <= 0.05 && downbeats >= 0.95 && phrases >= 0.9 &&
                result.mixIn !== null && result.mixOut !== null;

            return result;
        };

        // Gets copies of the track's channels for a worker.  The audio isn't kept, as the tests would push the
        // player's tracks out of the decoder's cache.
        const getChannels = async (trackId) => {

            const buffer = await Continua.Decoder.decode(trackId, { keep: false });

            return {
                left: buffer.getChannelData(0).slice(),
                right: buffer.numberOfChannels > 1 ? buffer.getChannelData(1).slice() : null
            };
        };

        /**
         * Runs a test: analyses the test case's track afresh (without storing the analysis) and compares it with
         * what was expected.
         *
         * @returns {Promise<{savedOn: number, result: object|null, error: string|null, found: object|null}>}
         */
        const runTest = async (testCase) => {

            const { trackId, savedOn } = testCase;
            const failed = (error) => ({ savedOn, result: null, error, found: null });

            if (!Continua.Library.isAvailable(trackId)) {

                return failed(Continua.Library.getTrack(trackId)
                    ? "The track's folder isn't connected"
                    : "The track isn't in the library: add its folder");
            }

            try {

                const { left, right } = await getChannels(trackId);
                const track = Continua.Library.getTrack(trackId);
                const found = await new Promise((resolve, reject) => {

                    // As Continua.Analyser does, but without storing the analysis.
                    const worker = new Worker(WORKER_URL);

                    worker.onmessage = (event) => {

                        if (event.data.progress !== undefined) return;

                        worker.terminate();

                        if (event.data.error) reject(new Error(event.data.error));
                        else resolve(event.data.result);
                    };

                    worker.onerror = (event) => {

                        worker.terminate();
                        reject(new Error(event.message || "The analysis couldn't be run"));
                    };

                    worker.postMessage({ id: 1, left, right, tagBpm: track?.tagBpm || null }, right ? [left.buffer, right.buffer] : [left.buffer]);
                });

                return { savedOn, result: compare(testCase.expected, found), error: null, found };
            }
            catch (error) {

                return failed(error.message);
            }
        };

        /**
         * Keeps the results in the browser, without the whole of the fresh analyses, or the errors, which may
         * only be that a folder isn't connected yet.
         */
        const storeResults = () => Continua.Store.setSetting(RESULTS_SETTING, {
            version: Continua.Analyser.VERSION,
            results: Array.from(results)
                .filter(([, { result }]) => result)
                .map(([trackId, { savedOn, result, found }]) => ({ trackId, savedOn, result, found: { mixIn: found.mixIn, mixOut: found.mixOut } }))
        });

        /**
         * Loads the results kept in the browser, unless the analysis has changed since.
         */
        const load = async () => {

            const stored = await Continua.Store.getSetting(RESULTS_SETTING, null);

            if (stored?.version !== Continua.Analyser.VERSION) return;

            for (const { trackId, ...entry } of stored.results) results.set(trackId, { ...entry, error: null });
        };

        /**
         * Gets how a test case's test stands.
         *
         * @returns {object|null} { isWaiting } or { isRunning }, its last result (see results), or null if it hasn't
         * been run since the test case was saved.
         */
        const getResult = (testCase) => {

            if (running.has(testCase.trackId)) return { isRunning: true };
            if (waiting.has(testCase.trackId)) return { isWaiting: true };

            const entry = results.get(testCase.trackId);

            return entry?.savedOn === testCase.savedOn ? entry : null;
        };

        // Runs one of the waiting tests, and then whichever is next.
        const runWaiting = async (trackId) => {

            try {

                // As it is now, as it may have been corrected, or removed, while it waited.
                const testCase = await Continua.Store.get("testCases", trackId);

                if (testCase) {

                    results.set(trackId, await runTest(testCase));
                    await storeResults();
                }
            }
            catch (error) {

                console.error(error);
            }

            const { resolve } = waiting.get(trackId);

            waiting.delete(trackId);
            running.delete(trackId);
            resolve();
            work();
            resultsChanged();
        };

        // Starts as many of the waiting tests as may run at once.
        const work = () => {

            for (const trackId of waiting.keys()) {

                if (running.size >= MAX_RUNNING) return;
                if (running.has(trackId)) continue;

                running.add(trackId);
                runWaiting(trackId);
            }
        };

        /**
         * Runs tests in the background, several at once, their results being kept (see getResult).  One
         * that's already waiting isn't run twice.
         *
         * @param {string[]} [trackIds] - Only these tracks' test cases, ahead of any that are waiting; all of them if
         * left out.
         * @returns {Promise} Resolved once they've all been run.
         */
        const run = async (trackIds) => {

            const wanted = trackIds || (await getAll()).map(testCase => testCase.trackId);
            const others = trackIds ? Array.from(waiting).filter(([trackId]) => !running.has(trackId) && !trackIds.includes(trackId)) : [];

            for (const trackId of wanted) {

                if (waiting.has(trackId)) continue;

                let resolve;
                const promise = new Promise(done => { resolve = done; });

                waiting.set(trackId, { promise, resolve });
            }

            const promises = wanted.map(trackId => waiting.get(trackId).promise);

            // To the back of the queue, behind these.
            for (const [trackId, item] of others) {

                waiting.delete(trackId);
                waiting.set(trackId, item);
            }

            work();
            resultsChanged();

            await Promise.all(promises);
        };

        const TEST_CASES_FORMAT = "ContinuaTestCases";

        // What files exported before the player was called Continua say.
        const EARLIER_TEST_CASES_FORMAT = "TemperTestCases";

        const exportJson = async () => JSON.stringify({ format: TEST_CASES_FORMAT, version: 1, testCases: await getAll() }, null, 1);

        /**
         * Imports test cases exported from here or another computer, matching each to a track in
         * the library by its id, or else by artist, title and duration.
         *
         * @returns {object} The number imported and the number with no matching track.
         */
        const importJson = async (json) => {

            const data = JSON.parse(json);

            if (![TEST_CASES_FORMAT, EARLIER_TEST_CASES_FORMAT].includes(data.format)) throw new Error("That isn't a file of Continua test cases.");

            let imported = 0;
            let unmatched = 0;

            for (const testCase of data.testCases) {

                let track = Continua.Library.getTrack(testCase.trackId);

                track ??= Continua.Library.getTracks().find(item =>
                    item.title === testCase.title && item.artist === testCase.artist &&
                    (!item.duration || !testCase.duration || Math.abs(item.duration - testCase.duration) < 2));

                if (!track) {

                    unmatched++;
                    continue;
                }

                // Its corrections are for testing against, and not for this track's own analysis.
                await Continua.Store.put("testCases", { ...testCase, trackId: track.id, restoredTo: track.id });
                imported++;
            }

            changed();

            return { imported, unmatched };
        };

        Continua.Events.continuaFoldersRead.handle(() => relink().catch(error => console.error(error)));

        return { load, getAll, add, setVerified, remove, compare, run, getResult, exportJson, importJson, BEAT_TOLERANCE, BPM_TOLERANCE };
    })();

    // -------------------------------------------------------------------------------------------
    // Start-up
    // -------------------------------------------------------------------------------------------

    /**
     * Loads everything stored, then reads the music folders for changes, and starts the
     * background analysis.  Called once the page's visualisations exist.
     */
    Continua.start = async () => {

        if (Continua.started) return;

        Continua.started = true;

        try {

            await Continua.Analyser.load();
            await Continua.Playlists.load();
            await Continua.TestCases.load();
            await Continua.Player.load();
            await Continua.Library.load();
        }
        catch (error) {

            console.error(error);
            Ren.PopupErrorMessage("Continua couldn't load its library.\n\n" + Ren.HtmlUtils.escapeHtml(error.message), { title: "Continua" });
        }
    };
})();
