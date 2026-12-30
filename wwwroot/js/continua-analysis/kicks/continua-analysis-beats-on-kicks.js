/**
 * Puts the beats on the kicks' attacks.
 */
Continua.AnalysisBeatsOnKicks = (() => {

    "use strict";

    /**
     * Gets the beats moved onto their kicks, where they have them, with the others spaced evenly
     * between.
     */
    const getBeatsOnKicks = (a, envelopes) => {

        const best = Continua.AnalysisKickChoosing.chooseKickFit(a, envelopes);

        if (!best) return a.beats;

        return Continua.AnalysisTempoCarrying.carrySteadyTempo(
            Continua.AnalysisKickFitting.fillUnfittedBeats(
                a.beats,
                Continua.AnalysisSteadySections.straightenSteadySections(best.fitted, a.beats),
                best.onsets,
                best.typicalOffset),
            envelopes);
    };

    /**
     * Moves the beats onto their kicks (see getBeatsOnKicks).
     */
    const nudgeBeatsOntoKicks = (a, envelopes) => {

        a.beats = getBeatsOnKicks(a, envelopes);
        a.beatyBits = Continua.AnalysisBeatyBits.beatyBitsFromBeats(a);
        Continua.AnalysisBeatsFilling.generateExtendedBeats(a);
    };

    return { getBeatsOnKicks, nudgeBeatsOntoKicks };
})();
