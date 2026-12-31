/**
 * How well a phrase grid lines up the parts of a track that are alike, as they're nearly always at
 * the same place in their phrases: where a phrase is longer or shorter, a grid that doesn't allow
 * for it puts them at different ones.
 */
Continua.AnalysisPhraseMatches = (() => {

    "use strict";

    const { PHRASE_BEATS } = Continua.AnalysisConstants;
    const { mod } = Continua.AnalysisNumbers;

    // The beats in each stretch of music matched: 4 bars.
    const STRETCH = PHRASE_BEATS;

    // How far apart (in half bars) the stretches of music matched may be, how many of the best
    // matches of each count, and the fewest there must be to choose them from.
    const MATCH_REACH = 96;
    const BEST_MATCHES = 2;
    const MIN_MATCHES = 4;

    /**
     * Gets the 4-bar stretches of a track most like the one around each half bar, a whole number of
     * bars from it, the most alike first, as lists of { others, likenesses }: the half bars they're
     * around, and how alike they are, up to 1.  Each is around its half bar, not from it, so that
     * where it crosses a slip it counts as on the side that most of it's on.
     */
    const getMatches = (sounds, count) => {

        const { patterns, product, runningTotal } =
            Continua.AnalysisPhrasePatterns.getSoundPatterns(sounds);
        const energies = runningTotal(patterns.map(pattern => product(pattern, pattern)));
        const middle = STRETCH / 4;
        const found = Array.from({ length: count }, () => []);

        for (let lag = STRETCH / 2; lag <= MATCH_REACH; lag += 2) {

            const beats = lag * 2;
            const products = runningTotal(patterns.map((pattern, i) =>
                i >= beats ? product(pattern, patterns[i - beats]) : 0));

            for (let half = lag; half * 2 + STRETCH <= sounds.length; half++) {

                const from = half * 2;
                const to = from + STRETCH;
                const energy = (energies[to] - energies[from]) *
                    (energies[to - beats] - energies[from - beats]);
                const likeness = (products[to] - products[from]) / Math.sqrt(energy || 1);
                const later = half + middle;

                found[later]?.push({ other: later - lag, likeness });
                found[later - lag]?.push({ other: later, likeness });
            }
        }

        return found.map(matches => {

            matches.sort((x, y) => y.likeness - x.likeness);

            return {
                others: matches.map(match => match.other),
                likenesses: matches.map(match => match.likeness)
            };
        });
    };

    /**
     * Creates what scores phrase grids, each given as its phase at each half bar (see
     * getPhrasePhases).
     */
    const createMatcher = (sounds, count, phraseBeats) => {

        // The half bars in a phrase.
        const PHASES = phraseBeats / 2;

        const matches = getMatches(sounds, count);

        // How alike each half bar's best matches are, wherever they are in their phrases, or null
        // with too few.
        const best = matches.map(({ likenesses }) => likenesses.length < MIN_MATCHES ? null :
            likenesses.slice(0, BEST_MATCHES).reduce((sum, likeness) => sum + likeness, 0) /
                BEST_MATCHES);

        const getPlaces = (phases) =>
            Int8Array.from(phases, (phase, half) => mod(half - phase, PHASES));

        /**
         * Gets how well a grid matches: the total, over the half bars, of how much less alike the
         * best matches at the same place in their phrases are than the best anywhere.  So it's 0 at
         * the most, and less the worse it is.
         */
        const getMatch = (phases) => {

            const places = getPlaces(phases);
            let total = 0;

            for (let half = 0; half < count; half++) {

                if (best[half] === null) continue;

                const { others, likenesses } = matches[half];
                let sum = 0;
                let found = 0;

                for (let i = 0; i < others.length && found < BEST_MATCHES; i++) {

                    if (places[others[i]] !== places[half]) continue;

                    sum += likenesses[i];
                    found++;
                }

                if (found === BEST_MATCHES) total += sum / BEST_MATCHES - best[half];
            }

            return total;
        };

        /**
         * Gets what each half bar would add to a grid's match in each phase, if the rest stayed as
         * they are, as a list by half bars of lists by phases.
         */
        const getGains = (phases) => {

            const places = getPlaces(phases);

            return matches.map(({ others, likenesses }, half) => {

                const gains = new Array(PHASES).fill(0);

                if (best[half] === null) return gains;

                const sums = new Array(PHASES).fill(0);
                const found = new Array(PHASES).fill(0);

                others.forEach((other, i) => {

                    const place = places[other];

                    if (found[place] === BEST_MATCHES) return;

                    sums[place] += likenesses[i];
                    found[place]++;
                });

                return gains.map((_, phase) => {

                    const place = mod(half - phase, PHASES);

                    return found[place] === BEST_MATCHES
                        ? sums[place] / BEST_MATCHES - best[half]
                        : 0;
                });
            });
        };

        return { getMatch, getGains };
    };

    return { createMatcher };
})();
