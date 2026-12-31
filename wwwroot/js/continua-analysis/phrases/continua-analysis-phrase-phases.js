/**
 * Which beat of a phrase each of the track's is, allowing for phrases that are longer or shorter.
 */
Continua.AnalysisPhrasePhases = (() => {

    "use strict";

    const { PHRASE_BEATS } = Continua.AnalysisConstants;
    const { maxOf, mod } = Continua.AnalysisNumbers;

    // What it costs the phrase grid to slip (for a phrase a bar or more longer or shorter than 4
    // bars), in strong section boundaries: it slips only where more evidence than this says so.
    // That's a lot, as nearly every track keeps to one grid throughout, however much its sound
    // changes on other bars.
    const PHRASE_SLIP_COST = 6;

    // What it costs where the music either side of the slip matches far better slipped: from
    // PHRASE_SLIP_COST, with the match (see getSlipMatches) up to WEAK_SLIP_MATCH better, to this,
    // from STRONG_SLIP_MATCH.  Not nothing, as there must be some evidence of a phrase starting
    // there too.
    const MATCHED_SLIP_COST = 1.5;
    const WEAK_SLIP_MATCH = 0.3;
    const STRONG_SLIP_MATCH = 0.5;

    // What it costs less for each unit of evidence there is of both the old grid's last phrase, 1
    // or 2 bars before the slip, and the new grid's first (that of whichever has less): a short
    // phrase between two clear changes, such as a break, is the commonest reason for the grid to
    // slip.
    const SHORT_PHRASE_DISCOUNT = 3.5;

    // The evidence where the kicks return after dropping out (see getKickReturns) of a phrase
    // starting there, or being halfway through; and, in standard deviations as for START_ON_PHRASE,
    // for the main grid.  Half a bar off the main grid, it's of a phrase starting there, and enough
    // to slip twice, onto it and back, as only then may it slip by a half bar.
    const KICK_RETURN_EVIDENCE = 4;
    const KICK_RETURN_ON_PLACE = 1.5;
    const HALF_BAR_RETURN_EVIDENCE = 15;

    // What it costs, for each phrase, to be half a bar off the track's main grid, which the whole
    // track's music favours, so that the grid goes back to it; and to start the track so, as with
    // half a bar before its first downbeat, which is less than slipping there.
    const OFF_MAIN_BARS_COST = 0.25;
    const HALF_BAR_START_COST = 3;

    // How many times the evidence where the grid slips by half a bar counts: a bar is cut short for
    // a change in the music, so it's where there is one.
    const HALF_BAR_SLIP_EVIDENCE = 2;

    /**
     * Gets, for each half bar, which half bar of the phrase grid (0 to 7, for 4-bar phrases) starts
     * phrases there: the path through the track that takes in the most evidence of phrases starting
     * on the half bars it says start them, less PHRASE_SLIP_COST each time it slips, so that it
     * follows the music where a phrase is a bar or more longer or shorter than the rest (such
     * as one with an extra bar), but not on a whim.  It costs less where the music either side of
     * the slip matches when slipped (see getSlipMatches), or where there's a short phrase before it
     * (see SHORT_PHRASE_DISCOUNT), or where a steady pattern of changes gives way to another (see
     * getPatternChange).  It slips only onto one that starts a phrase on the new grid, and then
     * keeps to that grid for a phrase at least, so as not to follow changes every bar.
     *
     * @param {number[]} evidence - Each half bar's evidence of starting a phrase.
     * @param {number} mainPhase - The phase of the track's main grid.
     * @param {number[]} kickReturns - The half bars the kicks return on (see getKickReturns), where
     * phrases start or are halfway through; only with one that's half a bar off the main grid may
     * it slip by a half bar.
     * @param {number[][]} slipMatches - How much better the music matches slipped, by bar (see
     *   getSlipMatches).
     * @param {number} phraseBeats - The beats in most of the track's phrases.
     */
    const getPhrasePhases = (evidence, mainPhase, kickReturns, slipMatches, phraseBeats) => {

        const count = evidence.length;

        if (!count) return [];

        // The states: the phase, and the half bars since the grid last slipped (up to a phrase,
        // settled).
        const PHASES = phraseBeats / 2;
        const returnHalves =
            Continua.AnalysisPhraseLengths.getReturnBeats(phraseBeats) / 2;
        const canHalveBars = kickReturns.some(half => mod(half - mainPhase, 2) !== 0);
        const SETTLED = PHASES;
        const state = (phase, since) => phase * (SETTLED + 1) + since;
        const stateCount = PHASES * (SETTLED + 1);
        const phases = Array.from({ length: PHASES }, (_, phase) => phase)
            .filter(phase => canHalveBars || phase % 2 === 0);

        // It looks for patterns of 4-bar phrases.
        const pattern = phraseBeats === PHRASE_BEATS
            ? Continua.AnalysisPhrasePatterns.getPatternChange(evidence)
            : null;

        const getSlipCost = (half, phase, other) => {

            if (pattern && phase === pattern.from && other === pattern.to &&
                Math.abs(half - pattern.half) <=
                    Continua.AnalysisPhrasePatterns.PATTERN_SLIP_REACH * 2) {

                return Continua.AnalysisPhrasePatterns.PATTERN_SLIP_COST;
            }

            const slip = mod(other - phase, PHASES);
            const match = slip % 2 === 0 && half % 2 === 0
                ? slipMatches[half / 2]?.[slip / 2] || 0
                : 0;
            const share = Math.max(
                0,
                Math.min(1, (match - WEAK_SLIP_MATCH) / (STRONG_SLIP_MATCH - WEAK_SLIP_MATCH)));

            const matchedCost = PHRASE_SLIP_COST + (MATCHED_SLIP_COST - PHRASE_SLIP_COST) * share;

            // The half bars since the old grid's last phrase started.
            const since = mod(half - phase, PHASES);
            // Not near the end, where the track stopping looks like a change.
            const isShortPhrase = (since === 2 || since === 4) && half + PHASES <= evidence.length;
            const shortPhraseCost = isShortPhrase
                ? PHRASE_SLIP_COST -
                    SHORT_PHRASE_DISCOUNT * Math.min(evidence[half - since] || 0, evidence[half])
                : PHRASE_SLIP_COST;

            return Math.min(matchedCost, shortPhraseCost);
        };

        let totals = new Array(stateCount).fill(-Infinity);
        const from = [];

        const isOffMainBars = (phase) => mod(phase - mainPhase, 2) !== 0;
        const getStartCost = (phase) => phase === mainPhase || phase === pattern?.from
            ? 0
            : isOffMainBars(phase)
            ? HALF_BAR_START_COST
            : PHRASE_SLIP_COST;

        const getGain = (half, phase) => {

            const place = mod(half - phase, PHASES);
            const isReturn = kickReturns.includes(half);

            if (isOffMainBars(phase)) {
                return place === 0
                    ? evidence[half] + (isReturn ? HALF_BAR_RETURN_EVIDENCE : 0) -
                        OFF_MAIN_BARS_COST
                    : 0;
            }

            return (place === 0 ? evidence[half] : 0) +
                (isReturn && place % returnHalves === 0 ? KICK_RETURN_EVIDENCE : 0);
        };

        for (const phase of phases) {
            totals[state(phase, SETTLED)] = getGain(0, phase) - getStartCost(phase);
        }

        from.push(new Array(stateCount).fill(-1));

        for (let half = 1; half < count; half++) {

            const next = new Array(stateCount).fill(-Infinity);
            const back = new Array(stateCount).fill(-1);

            const offer = (to, total, previous) => {

                if (total > next[to]) {

                    next[to] = total;
                    back[to] = previous;
                }
            };

            for (const phase of phases) {

                const gain = getGain(half, phase);

                for (let since = 0; since <= SETTLED; since++) {

                    const total = totals[state(phase, since)];

                    if (total === -Infinity) continue;

                    // On the same grid.
                    offer(
                        state(phase, Math.min(SETTLED, since + 1)),
                        total + gain,
                        state(phase, since));

                    // Slipping, once settled, onto a grid that starts a phrase on this half bar.
                    const other = mod(half, PHASES);

                    if (since === SETTLED && other !== phase && phases.includes(other)) {

                        const extra = mod(other - phase, 2) !== 0
                            ? evidence[half] * (HALF_BAR_SLIP_EVIDENCE - 1)
                            : 0;

                        offer(
                            state(other, 0),
                            total - getSlipCost(half, phase, other) + getGain(half, other) + extra,
                            state(phase, since));
                    }
                }
            }

            totals = next;
            from.push(back);
        }

        const result = new Array(count);
        let at = totals.indexOf(maxOf(totals));

        for (let half = count - 1; half >= 0; half--) {

            result[half] = Math.floor(at / (SETTLED + 1));
            at = from[half][at];
        }

        return result;
    };

    return { KICK_RETURN_ON_PLACE, getPhrasePhases };
})();
