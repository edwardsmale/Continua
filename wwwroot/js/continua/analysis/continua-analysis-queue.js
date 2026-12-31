/**
 * The tracks to analyse, one at a time: first those asked for (the playing and queued tracks), and
 * then, in the background, the rest of the library.
 */
Continua.AnalysisQueue = (() => {

    "use strict";

    // The tracks asked for, in order, ahead of the background analysis.
    const priority = [];

    let isRunning = false;
    let isBackgroundEnabled = true;
    let currentTrackId = null;

    // The jobs asked for and not yet done, by track id, each with the promise of its analysis.
    const requested = new Map();

    /**
     * Gets the track's analysis, analysing it first (ahead of the background analysis) if
     * it hasn't been.  Throws an error if it's too long to be.
     */
    const ensure = async (trackId) => {

        const existing = await Continua.Analyser.getAnalysis(trackId);

        if (existing) return existing;

        Continua.LibraryLongTracks.check(Continua.Library.getTrack(trackId));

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

    const status = (text, fraction) => Continua.Events.continuaAnalysisProgress.notify(
        { text, fraction, trackId: currentTrackId });

    const takeNextTrackId = () => {

        while (priority.length) {

            const trackId = priority.shift();

            if (Continua.Library.isAvailable(trackId)) return trackId;

            requested.get(trackId)?.reject(new Error("This track's folder isn't connected."));
            requested.delete(trackId);
        }

        if (!isBackgroundEnabled) return null;

        const next = Continua.Library.getTracks().find(track =>
            Continua.Analyser.needsAnalysis(track) && Continua.Library.isAvailable(track.id));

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
                const remaining = Continua.Library.getTracks()
                    .filter(Continua.Analyser.needsAnalysis).length;
                const label = "Analysing " + (track?.title || "track") +
                    (remaining > 1 ? " (" + remaining + " to go)" : "");

                try {

                    const existing = await Continua.Analyser.getAnalysis(trackId);
                    const analysis = existing || await Continua.Analyser.analyseNow(
                        trackId,
                        (fraction) => status(label, fraction),
                        isAskedFor);

                    // One corrected by hand is kept though it's from an older version, so it's done
                    // too: it would be the next to analyse for ever otherwise, and those after it
                    // would never be reached.
                    if (existing && Continua.Analyser.needsAnalysis(track)) {
                        await Continua.Library.updateTrack(
                            trackId,
                            { analysedVersion: Continua.Analyser.VERSION });
                    }

                    requested.get(trackId)?.resolve(analysis);
                }
                catch (error) {

                    // One found to be too long hasn't failed, and won't be tried again.
                    if (!Continua.LibraryLongTracks.isTooLong(track)) {

                        console.warn(
                            "Continua couldn't analyse " + (track?.path || trackId),
                            error);

                        await Continua.Library.updateTrack(trackId, { analysisFailed: true });
                    }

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
        ensure,
        setBackgroundEnabled,
        isBackgroundAnalysisEnabled,
        load
    };
})();
