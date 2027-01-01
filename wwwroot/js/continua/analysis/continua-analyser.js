/**
 * Analyses the tracks, and stores their analyses.  One isn't redone unless the file changes, the
 * analysis is improved (its VERSION goes up) or it's asked to be.  Those that are too long aren't
 * analysed at all (see Continua.LibraryLongTracks).
 */
Continua.Analyser = (() => {

    "use strict";

    // The analysis's version, which must match js/continua-analysis's VERSION (in
    // continua-analysis---constants.js).  The page doesn't load that, so it's repeated here.
    const VERSION = 25;

    // Cached analyses, by track id.
    const analyses = new Map();

    /**
     * Gets the track's stored analysis, if it has a current one.
     */
    const getAnalysis = async (trackId) => {

        if (analyses.has(trackId)) return analyses.get(trackId);

        const track = Continua.Library.getTrack(trackId);
        const analysis = await Continua.Store.get("analyses", trackId);

        if (!analysis || !track || analysis.stamp !== track.stamp ||
            (analysis.version !== VERSION && !analysis.corrected)) {

            return null;
        }

        analyses.set(trackId, analysis);

        return analysis;
    };

    // The analysis already worked out, without waiting for the store.
    const getCachedAnalysis = (trackId) => analyses.get(trackId) || null;

    const needsAnalysis = (track) => track.analysedVersion !== VERSION &&
        !track.analysisFailed && !Continua.LibraryLongTracks.isTooLong(track);

    const store = async (trackId, analysis) => {

        const track = Continua.Library.getTrack(trackId);

        analysis.trackId = trackId;
        analysis.stamp = track?.stamp;

        analyses.set(trackId, analysis);
        await Continua.Store.put("analyses", analysis);

        await Continua.Library.updateTrack(
            trackId,
            {
                analysedVersion: analysis.version,
                bpm: analysis.bpm,
                duration: analysis.duration,
                canMix: !!(analysis.mixIn && analysis.mixOut),
                analysisFailed: !analysis.beats.length
            });

        Continua.Events.continuaTrackAnalysed.notify(trackId);
    };

    /**
     * Analyses the track now, whether or not it has been already, and stores the analysis.  Throws
     * an error if it's too long, before decoding it if that can be told, as it takes a lot of
     * memory.
     */
    const analyseNow = async (trackId, onProgress, keepAudio) => {

        const track = Continua.Library.getTrack(trackId);

        if (track) await Continua.LibraryLongTracks.measure(track);

        Continua.LibraryLongTracks.check(track);

        const buffer = await Continua.Decoder.decode(trackId, { keep: keepAudio !== false });

        if (Continua.LibraryLongTracks.isTooLong(buffer)) {

            await Continua.Library.updateTrack(trackId, { duration: buffer.duration });
            Continua.LibraryLongTracks.check(buffer);
        }

        onProgress?.(0);

        const analysis = await Continua.AnalysisWorker.runOnWorker(
            buffer,
            track?.tagBpm || null,
            onProgress);

        await store(trackId, analysis);

        return analysis;
    };

    /**
     * Analyses the track again, from scratch, throwing away any corrections.
     */
    const reanalyse = async (trackId, onProgress) => {

        // Before its analysis is forgotten.
        Continua.LibraryLongTracks.check(Continua.Library.getTrack(trackId));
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

    return {
        VERSION,
        getAnalysis,
        getCachedAnalysis,
        needsAnalysis,
        analyseNow,
        reanalyse,
        saveCorrected
    };
})();
