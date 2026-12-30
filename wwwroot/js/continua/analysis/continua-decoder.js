/**
 * Decodes tracks into AudioBuffers, at 44.1 kHz (the rate both the analysis and the player
 * work at), keeping the few most recently used, as each is tens of megabytes.
 */
Continua.Decoder = (() => {

    "use strict";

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

        while (cache.size > CACHE_SIZE) {
            cache.delete(cache.keys().next().value);
        }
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
