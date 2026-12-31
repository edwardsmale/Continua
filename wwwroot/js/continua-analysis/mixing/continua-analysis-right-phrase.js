/**
 * The right phrase: the mix-out, near the end of the track.
 */
Continua.AnalysisRightPhrase = (() => {

    "use strict";

    const { entryWithMaxValue, getMedian } = Continua.AnalysisNumbers;
    const { PHRASE_BEATS } = Continua.AnalysisConstants;

    // How much bigger than the track's typical one a lift in the music (see getLift) must be where
    // the mix ends to count against it, and how much each time bigger still does: the track would
    // be left just as its chorus started.
    const BIG_LIFT = 1.1;
    const LIFT_WEIGHT = 4;

    /**
     * The right phrase, the outgoing track's part of a mix: it ends on the bar most favoured by
     * the 4 and 16-beat phrase scores 64 beats before it (or as long as its mix phrases are: see
     * getMixLengths) and nearness to the end, but not where the music lifts, and starts 16 or
     * 8 bars before that (after the left phrase), where the 4-beat phrase score is highest.
     *
     * Unlike BeatMap's, it ends on a phrase start (see chooseGrid), and starts on one too.
     */
    const determineRightPhrase = (a) => {

        const numBeats = a.beats.length;
        let scores = new Map();

        // On a phrase start in the second half of the track, so that most of it is played; or else
        // (if there's no mix-out there) on any phrase start, or on any bar.
        for (const [onPhrases, earliest] of [[true, numBeats / 2], [true, 0], [false, 0]]) {

            scores = getRightPhraseScores(a, numBeats, onPhrases, earliest);

            if (scores.size) break;
        }

        if (scores.size === 0) throw Continua.AnalysisFailure.create("No mix-out found");

        const phraseBeatIndex = entryWithMaxValue(scores);
        const startIndex = Continua.AnalysisMixPhrases.chooseMixStart(
            a,
            phraseBeatIndex,
            Continua.AnalysisMixPhrases.SHORTER_MIX_OUT_MARGIN,
            index => a.extendedBeats.has(index) &&
                a.extendedBeats.get(index) > a.leftPhrase.stopPos);
        let fitBeats = phraseBeatIndex - startIndex;

        if (phraseBeatIndex >= a.extendedLast) fitBeats -= (phraseBeatIndex - a.extendedLast) + 1;

        if (!a.extendedBeats.has(startIndex) || !a.extendedBeats.has(phraseBeatIndex)) {
            throw Continua.AnalysisFailure.create("No mix-out found");
        }

        a.rightPhrase = Continua.AnalysisMixPhrases.makePhrase(
            a,
            startIndex,
            phraseBeatIndex,
            fitBeats);
    };

    // Gets a function that gets what a mix ending on a beat has its score divided by, for the music
    // lifting there, as it does into a chorus: 1, or more for a big lift.
    const createLiftCosts = (a) => {

        const sounds = Continua.AnalysisSounds.getBeatSounds(a);
        const getLift = (index) => Continua.AnalysisSounds.getLift(sounds, index, PHRASE_BEATS);
        const typical = getMedian(sounds.map((_, index) => Math.abs(getLift(index)))
            .filter(lift => lift > 0)) || 1;

        return (index) => 1 + LIFT_WEIGHT * Math.max(0, getLift(index) / typical - BIG_LIFT);
    };

    // The bars that could end the right phrase, with their scores: only phrase starts if onPhrases,
    // and only those a mix phrase's length or more after the earliest beat index.
    const getRightPhraseScores = (a, numBeats, onPhrases, earliest) => {

        const scores = new Map();
        const [length] = Continua.AnalysisMixPhrases.getMixLengths(a);
        const getLiftCost = createLiftCosts(a);

        for (const key of Continua.AnalysisMixPhrases.barIndexes(a)) {

            if (onPhrases && !Continua.AnalysisGrid.isPhraseStart(a, key)) continue;

            if (key - length < earliest) continue;

            // With room for its start (16 beats at least) after the left phrase.
            if (!a.extendedBeats.has(key - 16) ||
                a.extendedBeats.get(key - 16) <= a.leftPhrase.stopPos) {

                continue;
            }

            const score4 = Continua.AnalysisPhraseScores.getPh(a, key - length, 4);
            const score16 = Continua.AnalysisPhraseScores.getPh(a, key - length, 16);

            if (score4 > 0 && score16 > 0) {

                const dist = 100 * (numBeats - key) / numBeats;

                // BeatMap divides by the distance from the end, which is 0 or less at the last
                // beat and beyond: those are left out, as they'd always win.
                if (dist > 0) scores.set(key, score4 * score16 / dist / getLiftCost(key));
            }
        }

        return scores;
    };

    return { determineRightPhrase };
})();
