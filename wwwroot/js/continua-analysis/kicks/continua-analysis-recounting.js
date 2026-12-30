/**
 * Counts the beats between two steady sections again, where there's one too many or too few.
 */
Continua.AnalysisRecounting = (() => {

    "use strict";

    // The most times the number of beats between two steady sections is put right (see
    // recountBeats).
    const MAX_RECOUNTS = 8;

    // And how many of the beats on kicks must still be on them then.
    const RECOUNT_KICK_SHARE = 0.95;

    /**
     * Gets the beats with the wrong number of them between two steady sections put right, or null
     * if there are none: where the kicks after a quiet part carry on just where those before it
     * would have, at the same tempo, but with more or fewer beats between them than were found, as
     * when the beats found in the quiet part ran fast or slow. The positions are the kicks', or the
     * beats' as found, which are shift from the beats.
     */
    const getRecountedBeats = (a, envelopes, fit, positions, shift) => {

        const sections = Continua.AnalysisSteadySections.getSteadySections(positions);

        for (let i = 0; i < sections.length - 1; i++) {

            for (let j = i + 1; j < sections.length; j++) {

                const { points, line } = sections[i];
                const last = points[points.length - 1].x;
                const first = sections[j].points[0].x;
                const beatLength = line.at(1) - line.at(0);
                const count = Math.round((sections[j].line.at(first) - line.at(last)) / beatLength);
                const extra = count - (first - last);

                if (!extra || count < 1) continue;

                // The kicks after them are where those before them would be, or nearly, at nearly
                // the same tempo.
                const later = sections[j].line;
                const joined = Continua.AnalysisSteadySections.joinSections(
                    points,
                    sections[j].points.map(point => ({ x: point.x + extra, y: point.y })));
                const isNearlySame = Math.abs((later.at(1) - later.at(0)) / beatLength - 1) <=
                    Continua.AnalysisOffBeats.SLIP_TEMPO_TOLERANCE &&
                    Math.abs((later.at(first) - line.at(last)) / beatLength - count) <=
                        Continua.AnalysisOffBeats.SLIP_TOLERANCE;

                if (!joined && !isNearlySame) continue;

                const step = (later.at(first) - line.at(last)) / count;
                const between = Array.from({ length: count - 1 }, (_, k) => (joined
                    ? joined.line.at(last + 1 + k)
                    : line.at(last) + step * (k + 1)) - shift);
                const beats = a.beats.slice(0, last + 1).concat(between, a.beats.slice(first));

                // Not if clearly fewer are then on kicks: the tempo did change between them.
                const recounted = Continua.AnalysisKickChoosing.chooseKickFit({ beats }, envelopes);

                if ((recounted?.count || 0) >= fit.count * RECOUNT_KICK_SHARE) return beats;
            }
        }

        return null;
    };

    /**
     * Carries a steady tempo through the quiet parts of a track (see getRecountedBeats).  It's done
     * before the downbeats and phrases are found, as they go by the number of beats.
     */
    const recountBeats = (a, envelopes) => {

        for (let round = 0; round < MAX_RECOUNTS; round++) {

            const fit = Continua.AnalysisKickChoosing.chooseKickFit(a, envelopes);
            const beats = fit && (getRecountedBeats(a, envelopes, fit, fit.fitted, fit.shift) ||
                getRecountedBeats(a, envelopes, fit, a.beats, 0));

            if (!beats) return;

            const extra = beats.length - a.beats.length;

            a.beats = beats;
            a.beatyBits = Continua.AnalysisBeatyBits.beatyBitsFromBeats(a);
            Continua.AnalysisBeatsFilling.generateExtendedBeats(a);

            a.warnings.push(Math.abs(extra) + " beat" + (Math.abs(extra) === 1 ? "" : "s") +
                (extra > 0 ? " added" : " removed") + " in a quiet part, to keep the tempo steady");
        }
    };

    return { MAX_RECOUNTS, recountBeats };
})();
