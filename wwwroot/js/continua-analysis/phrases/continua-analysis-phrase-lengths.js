/**
 * How long most of the track's phrases are: nearly always 4 bars, but some tracks have phrases of
 * another length throughout, such as 6 bars.
 */
Continua.AnalysisPhraseLengths = (() => {

    "use strict";

    const { PHRASE_BEATS } = Continua.AnalysisConstants;

    const BAR = 4;
    const USUAL_BARS = PHRASE_BEATS / BAR;

    // The other lengths looked for, in bars.  Not 2 or 8, whose phrases line up with 4-bar ones.
    // One that's twice another comes after it.
    const UNUSUAL_BARS = [3, 5, 6, 7];

    // How far apart (in bars) the parts of the track compared may be, and the fewest bars there
    // must be to compare for a distance to count.
    const MAX_DISTANCE = 24;
    const MIN_COMPARED = 16;

    // How alike the parts a whole number of phrases apart must be on the whole, up to 1, and how
    // much more so than those any other number of bars apart, for phrases of an unusual length.
    const MIN_LIKENESS = 0.1;
    const MIN_MARGIN = 0.08;

    // How much more alike the parts an even number of phrases apart must be than those an odd
    // number apart for the phrases to be twice as long: 6 bars, not 3.
    const MIN_DOUBLE_MARGIN = 0.05;

    const getMean = (values) =>
        values.reduce((sum, value) => sum + value, 0) / (values.length || 1);

    /**
     * Gets how alike the beats that are each number of bars apart are, up to 1, by how each one's
     * sound differs from those around it, as a list of { bars, likeness }.
     */
    const getLikenesses = (sounds) => {

        const { patterns, product } = Continua.AnalysisPhrasePatterns.getSoundPatterns(sounds);
        const energies = patterns.map(pattern => product(pattern, pattern));
        const likenesses = [];

        for (let bars = 1; bars <= MAX_DISTANCE; bars++) {

            const distance = bars * BAR;

            if (patterns.length - distance < MIN_COMPARED * BAR) break;

            let total = 0;
            let earlier = 0;
            let later = 0;

            for (let i = distance; i < patterns.length; i++) {

                total += product(patterns[i], patterns[i - distance]);
                earlier += energies[i - distance];
                later += energies[i];
            }

            likenesses.push({ bars, likeness: total / Math.sqrt(earlier * later || 1) });
        }

        return likenesses;
    };

    /**
     * Gets the number of beats in most of the track's phrases: 16, unless the track repeats itself
     * after phrases of another length far more than it does after any other number of bars, and
     * after 4-bar phrases above all.
     */
    const getPhraseBeats = (sounds) => {

        const likenesses = getLikenesses(sounds);
        const getLikeness = (isIncluded) => {

            const included = likenesses.filter(({ bars }) => isIncluded(bars));

            return included.length ? getMean(included.map(item => item.likeness)) : null;
        };

        let best = USUAL_BARS;
        let bestMargin = MIN_MARGIN;

        for (const length of UNUSUAL_BARS) {

            const likeness = getLikeness(bars => bars % length === 0);
            const others = getLikeness(bars => bars % length !== 0);
            const usual = getLikeness(bars => bars % length !== 0 && bars % USUAL_BARS === 0);

            if (likeness === null || others === null || usual === null) continue;
            if (likeness < MIN_LIKENESS) continue;

            const margin = likeness - Math.max(others, usual);

            // Twice the best so far fits wherever that does, so it's only compared with that.
            if (length === best * 2) {

                const odd = getLikeness(bars => bars % length === best);

                if (likeness - odd >= MIN_DOUBLE_MARGIN) best = length;
            }
            else if (margin > bestMargin) {

                best = length;
                bestMargin = margin;
            }
        }

        return best * BAR;
    };

    /**
     * Gets how often, in beats, kicks that drop out return (see getKickReturns), counting from a
     * phrase's start: at its start or halfway through it, if that's on a bar.
     */
    const getReturnBeats = (phraseBeats) =>
        phraseBeats % (BAR * 2) === 0 ? phraseBeats / 2 : phraseBeats;

    return { getLikenesses, getPhraseBeats, getReturnBeats };
})();
