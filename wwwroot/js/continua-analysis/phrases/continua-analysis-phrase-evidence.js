/**
 * The evidence, bar by bar, for a phrase starting there.
 */
Continua.AnalysisPhraseEvidence = (() => {

    "use strict";

    const { getMedian } = Continua.AnalysisNumbers;

    // How many of the bars with the most evidence of starting a phrase scale it: their mean is 1.
    const STRONG_BOUNDARIES = 10;

    // How many bars either side a bar's evidence of starting a phrase is measured against.
    const PHRASE_CONTEXT_BARS = 4;

    // The most evidence of starting a phrase a bar can have, so that one big change (as at the end
    // of a track) doesn't outweigh all the rest.
    const PHRASE_EVIDENCE_LIMIT = 1.5;

    /**
     * Gets each half bar's evidence of starting a phrase: how much more than is typical the sound
     * of the 4 beats from it differs from the 4 before (or, for less, of those from a beat or two
     * either side, as fills and risers before a section often move where it's found); and then how
     * much more that is than those whole bars from it, as many tracks change a little every bar. As
     * the square root, so that one big change doesn't outweigh several smaller ones, of it scaled
     * so that the strongest bars' (away from the track's ends) is 1 on the whole, and at most
     * PHRASE_EVIDENCE_LIMIT.
     */
    const getPhraseEvidence = (sounds, numHalfBars) => {

        const changes = [];

        for (let i = 0; i <= sounds.length; i++) {
            changes.push(Continua.AnalysisSounds.getSoundChange(sounds, i, 4));
        }

        const typical = getMedian(changes.filter(change => change > 0));
        const excess = (index) => index >= 0 && index < changes.length
            ? Math.max(0, changes[index] - typical)
            : 0;
        const raw = [];

        for (let half = 0; half < numHalfBars; half++) {

            const i = half * 2;

            raw.push(Math.max(
                excess(i),
                0.75 * Math.max(excess(i - 1), excess(i + 1)),
                0.5 * Math.max(excess(i - 2), excess(i + 2))));
        }

        // How much more than the median of those whole bars from it.
        const contrast = raw.map((value, half) => {

            const around = [];

            for (let bars = -PHRASE_CONTEXT_BARS; bars <= PHRASE_CONTEXT_BARS; bars++) {

                const other = half + bars * 2;

                if (bars && other >= 0 && other < numHalfBars) around.push(raw[other]);
            }

            return Math.max(0, value - (around.length ? getMedian(around) : 0));
        });

        const strongest = contrast.filter((_, half) => half % 2 === 0)
            .slice(2, -2)
            .filter(value => value > 0)
            .sort((x, y) => y - x)
            .slice(0, STRONG_BOUNDARIES);
        const scale = strongest.length
            ? strongest.reduce((sum, value) => sum + value, 0) / strongest.length
            : 1;

        return contrast.map(value => Math.min(PHRASE_EVIDENCE_LIMIT, Math.sqrt(value / scale)));
    };

    return { getPhraseEvidence };
})();
