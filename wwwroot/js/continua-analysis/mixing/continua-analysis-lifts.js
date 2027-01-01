/**
 * Lifts: where the music gets louder and fuller, as it does into a chorus.
 */
Continua.AnalysisLifts = (() => {

    "use strict";

    const { PHRASE_BEATS } = Continua.AnalysisConstants;
    const { getMedian } = Continua.AnalysisNumbers;

    // How much bigger than the track's typical one a lift must be where a mix ends to count
    // against its mix-out, and how much each time bigger still does: the track would be left just
    // as its chorus started.
    const BIG_LIFT = 1.1;
    const LIFT_WEIGHT = 4;

    /**
     * Gets a function that gets the lift at a beat, as how many times bigger than the track's
     * typical one it is, less than 0 where the music drops.
     */
    const createGetLift = (sounds) => {

        const getLift = (index) => Continua.AnalysisSounds.getLift(sounds, index, PHRASE_BEATS);
        const typical = getMedian(sounds.map((_, index) => Math.abs(getLift(index)))
            .filter(lift => lift > 0)) || 1;

        return (index) => getLift(index) / typical;
    };

    /**
     * Gets what a mix-out has its score divided by for the lift where it ends: 1, or more for a
     * big one.
     */
    const getLiftCost = (lift) => 1 + LIFT_WEIGHT * Math.max(0, lift - BIG_LIFT);

    return { createGetLift, getLiftCost };
})();
