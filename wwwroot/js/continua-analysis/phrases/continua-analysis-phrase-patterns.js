/**
 * How well the track repeats itself from phrase to phrase, to find where a phrase is longer or
 * shorter.
 */
Continua.AnalysisPhrasePatterns = (() => {

    "use strict";

    const { PHRASE_BEATS } = Continua.AnalysisConstants;
    const { mod } = Continua.AnalysisNumbers;

    // How many beats either side of a bar are matched, and how many of the best matches count.
    const SLIP_MATCH_REACH = 96;
    const SLIP_MATCHES = 4;

    // For a steady pattern of changes to give way to another (see getPatternChange): how many bars
    // apart the changes are, how many of them to look at on each side, how many of those must have
    // some evidence, and how much; how far each pattern must outweigh the other on its own side,
    // from 0 to 1; how many bars from there the grid may slip; and what it costs to.
    const PATTERN_BARS = 8;
    const PATTERN_CHANGES = 8;
    const MIN_PATTERN_CHANGES = 5;
    const MIN_PATTERN_EVIDENCE = 0.1;
    const MIN_PATTERN_CONTRAST = 0.5;
    const PATTERN_SLIP_REACH = 8;
    const PATTERN_SLIP_COST = 1;

    /**
     * Gets the beats' patterns, how each one's sound differs from those around it, with what's
     * needed to compare them.
     */
    const getSoundPatterns = (sounds) => {

        const patterns = sounds.map((sound, i) => {

            const around = sounds.slice(Math.max(0, i - PHRASE_BEATS / 2), i + PHRASE_BEATS / 2);

            return sound.map((value, band) =>
                value - around.reduce((sum, other) => sum + other[band], 0) / around.length);
        });

        const runningTotal = (values) => {

            const totals = [0];

            for (const value of values) {
                totals.push(totals[totals.length - 1] + value);
            }

            return totals;
        };

        const product = (x, y) => x.reduce((sum, value, band) => sum + value * y[band], 0);

        return { patterns, runningTotal, product };
    };

    /**
     * Gets, for each bar, how much better the music after it matches the music before it with the
     * phrases slipped there by a bar or more than without (as a list by bars), from 0 to 1: the
     * similarity of the most alike 4-bar stretches either side of it, by how their beats' sounds
     * differ from those around them.
     */
    const getSlipMatches = (sounds, numBars, phraseBars) => {

        const count = sounds.length;
        const width = PHRASE_BEATS;
        const { patterns, runningTotal, product } = getSoundPatterns(sounds);
        const energies = runningTotal(patterns.map(pattern => product(pattern, pattern)));

        // By how many beats apart they are, a whole number of bars, how alike the stretches from
        // each beat and from that many beats before it are.
        const similarities = new Map();

        for (let lag = width; lag <= SLIP_MATCH_REACH * 2 - width; lag += 4) {

            const products = runningTotal(
                patterns.map((pattern, i) => i >= lag ? product(pattern, patterns[i - lag]) : 0));
            const values = new Float32Array(count);

            for (let i = lag; i + width <= count; i++) {

                const energy = (energies[i + width] - energies[i]) *
                    (energies[i - lag + width] - energies[i - lag]);

                values[i] = (products[i + width] - products[i]) / Math.sqrt(energy || 1);
            }

            similarities.set(lag, values);
        }

        const matches = [];

        for (let bar = 0; bar < numBars; bar++) {

            const index = bar * 4;
            const found = Array.from({ length: phraseBars }, () => []);

            for (const [lag, values] of similarities) {

                const from = Math.max(index, index - SLIP_MATCH_REACH + lag);
                const to = Math.min(count, index + SLIP_MATCH_REACH) - width;

                // The one before it ends by the bar.
                for (let i = from; i <= to && i - lag + width <= index; i++) {
                    if (i >= lag) found[lag / 4 % phraseBars].push(values[i]);
                }
            }

            // The mean of the best few, or 0 with too few.
            const means = found.map(values => values.length < SLIP_MATCHES ? 0 :
                values.sort((x, y) => y - x)
                    .slice(0, SLIP_MATCHES)
                    .reduce((sum, value) => sum + value, 0) / SLIP_MATCHES);

            const isEnough = found[0].length >= SLIP_MATCHES;

            matches.push(
                means.map((mean, slip) => slip && isEnough ? Math.max(0, mean - means[0]) : 0));
        }

        return matches;
    };

    /**
     * Gets where a steady pattern of changes, one every 8 bars, most clearly gives way to another
     * that's 1 to 3 bars off its phrases, if it does.  In a quiet track no one change is clear
     * enough for the grid to slip, but such a pattern before and after is.
     *
     * @param {number[]} evidence - Each half bar's evidence of starting a phrase.
     * @returns {{half: number, from: number, to: number}|null} The half bar, and the phases before
     *   and after it.
     */
    const getPatternChange = (evidence) => {

        // The last 2 bars don't count, as the track stopping looks like a change.
        const bars = evidence.filter((_, half) => half % 2 === 0).slice(0, -2);
        const PHRASE_BARS = PHRASE_BEATS / 4;
        const reach = PATTERN_BARS * PATTERN_CHANGES;
        const offsets = Array.from({ length: PATTERN_BARS }, (_, offset) => offset);

        const getPatterns = (start, end) => offsets.map(offset => {

            const values = [];

            for (let bar = Math.max(0, start) + mod(offset - Math.max(0, start), PATTERN_BARS);
                bar < Math.min(end, bars.length); bar += PATTERN_BARS) {

                values.push(bars[bar]);
            }

            return {
                total: values.reduce((sum, value) => sum + value, 0),
                isSteady: values.filter(value => value > MIN_PATTERN_EVIDENCE).length >=
                    MIN_PATTERN_CHANGES
            };
        });

        // How far a pattern outweighs those of another grid, which could be on either of its
        // phrases.
        const getContrast = (patterns, own, other) => {

            const total = patterns[own].total;
            const otherTotal = Math.max(
                patterns[other].total,
                patterns[mod(other + PHRASE_BARS, PATTERN_BARS)].total);

            return (total - otherTotal) / (total + otherTotal);
        };

        let best = null;

        for (let bar = PATTERN_BARS; bar < bars.length - PATTERN_BARS; bar++) {

            const before = getPatterns(bar - reach, bar);
            const after = getPatterns(bar, bar + reach);

            for (const from of offsets.filter(offset => before[offset].isSteady)) {

                for (const to of offsets.filter(offset => after[offset].isSteady &&
                    mod(offset - from, PHRASE_BARS) !== 0)) {

                    const contrast = Math.min(
                        getContrast(before, from, to),
                        getContrast(after, to, from));

                    if (contrast >= MIN_PATTERN_CONTRAST && contrast > (best?.contrast ?? 0)) {
                        best = {
                            half: bar * 2,
                            from: (from % PHRASE_BARS) * 2,
                            to: (to % PHRASE_BARS) * 2,
                            contrast
                        };
                    }
                }
            }
        }

        return best;
    };

    return {
        PATTERN_SLIP_REACH,
        PATTERN_SLIP_COST,
        getSoundPatterns,
        getSlipMatches,
        getPatternChange
    };
})();
