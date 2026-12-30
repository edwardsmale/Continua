/**
 * BeatDetector: finds the track's beats, a stage at a time.
 */
Continua.AnalysisBeatPositions = (() => {

    "use strict";

    const determineBeatPositions = (a) => {

        a.beatyBits = Continua.AnalysisBeatyBitsFinding.calculateBeatyBits(a);
        Continua.AnalysisLocalBeatLengths.determineBeatLengths(a);

        Continua.AnalysisBeatyBitsExtending.correctOffBeatBeatyBits(a);
        a.beats = Continua.AnalysisBeatyBits.flatten(a.beatyBits);
        Continua.AnalysisLocalBeatLengths.determineBeatLengths(a);

        Continua.AnalysisBeatyBitsExtending.extendBeatyBitsStart(a);
        a.beats = Continua.AnalysisBeatyBits.flatten(a.beatyBits);

        Continua.AnalysisBeatyBitsExtending.extendBeatyBitsEnd(a);
        a.beats = Continua.AnalysisBeatyBits.flatten(a.beatyBits);

        a.beats = Continua.AnalysisBeatsFilling.fillGapsBetweenBeats(a);
        a.beatyBits = Continua.AnalysisBeatyBits.beatyBitsFromBeats(a);

        Continua.AnalysisBeatsFilling.roundBeatyBitsToWholeBars(a);
        a.beats = Continua.AnalysisBeatyBits.flatten(a.beatyBits);

        a.beats = Continua.AnalysisBeatsFilling.fillWholeBarsBetweenBeats(a);
        a.beatyBits = Continua.AnalysisBeatyBits.beatyBitsFromBeats(a);

        if (a.beats.length < 64) {
            throw Continua.AnalysisFailure.create("Not enough beats (" + a.beats.length + ")");
        }

        Continua.AnalysisBeatsFilling.generateExtendedBeats(a);
    };

    return { determineBeatPositions };
})();
