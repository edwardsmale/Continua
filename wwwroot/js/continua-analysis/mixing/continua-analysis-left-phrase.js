/**
 * The left phrase: the mix-in, near the start of the track.
 */
Continua.AnalysisLeftPhrase = (() => {

    "use strict";

    const { entryWithMaxValue } = Continua.AnalysisNumbers;

    /**
     * The left phrase, the incoming track's part of a mix: it ends on the bar, between the 64th
     * and 192nd beats, most favoured by the 16-beat phrase score and (a little) nearness to the
     * start, and starts 16 or 8 bars before that, where the 4-beat phrase score is highest.
     *
     * Unlike BeatMap's, it ends on a phrase start (see chooseGrid), and starts on one too.
     */
    const determineLeftPhrase = (a) => {

        const numBeats = a.beats.length;
        let scores = new Map();

        // On a phrase start, or else (if there's no mix-in on one) on any bar.
        for (const onPhrases of [true, false]) {

            scores = getLeftPhraseScores(a, numBeats, onPhrases);

            if (scores.size) break;
        }

        if (scores.size === 0) throw Continua.AnalysisFailure.create("No mix-in found");

        const phraseBeatIndex = entryWithMaxValue(scores);
        const startIndex = Continua.AnalysisMixPhrases.chooseMixStart(
            a,
            phraseBeatIndex,
            Continua.AnalysisMixPhrases.SHORTER_MIX_IN_MARGIN,
            () => true);

        a.leftPhrase = Continua.AnalysisMixPhrases.makePhrase(
            a,
            startIndex,
            phraseBeatIndex,
            phraseBeatIndex - startIndex);
    };

    // How much the left phrase's end is favoured for being near the start of the track: its score
    // is divided by the beats before it to this power.
    const LEFT_PHRASE_NEARNESS = 0.25;

    // The bars that could end the left phrase, with their scores: only phrase starts if onPhrases.
    const getLeftPhraseScores = (a, numBeats, onPhrases) => {

        const scores = new Map();

        for (const key of Continua.AnalysisMixPhrases.barIndexes(a)) {

            if (onPhrases && !Continua.AnalysisGrid.isPhraseStart(a, key)) continue;

            if (numBeats - key < 128) continue;

            if (key < 64) continue;

            if (key > 64 * 3) break;

            const score4 = Continua.AnalysisPhraseScores.getPh(a, key, 4);
            const score16 = Continua.AnalysisPhraseScores.getPh(a, key, 16);

            if (score4 > 0 && score16 > 0) {
                scores.set(key, score16 / Math.pow(key, LEFT_PHRASE_NEARNESS));
            }
        }

        return scores;
    };

    return { determineLeftPhrase };
})();
