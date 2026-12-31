/**
 * Places the phrase grid's slips, where a phrase is longer or shorter than the rest, all together,
 * by how well the parts of the track that are alike then line up (see
 * Continua.AnalysisPhraseMatches), as well as by the changes in the music that getPhrasePhases goes
 * by.  A track may slip at every verse, and one slip alone doesn't show that.
 */
Continua.AnalysisPhraseSlips = (() => {

    "use strict";

    const { mod } = Continua.AnalysisNumbers;

    // The grids there are, a whole number of bars apart, by the half bars in a phrase.
    const getBarPhases = (PHASES) => Array.from({ length: PHASES / 2 }, (_, bar) => bar * 2);

    // What a grid's match counts for, against the evidence of phrases starting on its phrase
    // starts.
    const MATCH_WEIGHT = 1.2;

    // What each slip costs, less for the evidence of a phrase starting there, and more if it leaves
    // a phrase a bar short, which is rare: an extra bar or 2 is what most tracks that slip have.
    const SLIP_COST = 3.3;
    const SLIP_EVIDENCE = 1.5;
    const BAR_SHORT_COST = 1;

    // What it costs to start off the track's main grid, and what it counts for the sound to start
    // on a phrase.
    const START_OFF_MAIN_COST = 1;
    const SOUND_START = 2.5;

    // The evidence where the kicks return (see getKickReturns) of a phrase starting there, or being
    // halfway through.
    const KICK_RETURN_EVIDENCE = 4;

    // How much better a grid must be than the one getPhrasePhases found to be taken instead.
    const MIN_IMPROVEMENT = 1.5;

    // The least evidence of a phrase starting on a half bar for a slip to be put there, however
    // well the track then matches, as steady music may match nearly as well on any grid; and for
    // two to be tried together; how far (in half bars) two slips are moved together, or the whole
    // grid; and the most times the best change is made, and the path found again.
    const MIN_SLIP_EVIDENCE = 0.4;
    const MIN_PAIR_EVIDENCE = 0.5;
    const PAIR_REACH = 40;
    const GRID_REACH = 16;
    const MAX_CHANGES = 12;
    const MAX_PATHS = 6;
    const MAX_ROUNDS = 4;

    // For slips that come regularly, as at the end of every verse (see getRegularGrid): the fewest
    // of them, the fewest phrases from one to the next, and the least evidence of a phrase starting
    // on each.
    const MIN_REGULAR_SLIPS = 3;
    const MIN_REGULAR_PHRASES = 2;
    const MIN_REGULAR_EVIDENCE = 0.3;

    // A grid's slips, as the half bars they're on.  From each on, phrases start one after another
    // from it.
    const getSlips = (phases) => phases.map((_, half) => half)
        .filter(half => half > 0 && phases[half] !== phases[half - 1]);

    const toPhases = (first, slips, count, PHASES) => {

        const phases = [];
        let next = 0;
        let phase = first;

        for (let half = 0; half < count; half++) {

            if (half === slips[next]) phase = mod(slips[next++], PHASES);

            phases.push(phase);
        }

        return phases;
    };

    /**
     * Gets what scores the grids: { getTotal, getPath }, by the evidence, and how well they match.
     */
    const createScorer = (track) => {

        const { evidence, mainPhase, startHalf, kickReturns, matcher, phraseBeats } = track;
        const count = evidence.length;
        const PHASES = phraseBeats / 2;
        const returnHalves =
            Continua.AnalysisPhraseLengths.getReturnBeats(phraseBeats) / 2;

        const getGain = (half, phase) => {

            const place = mod(half - phase, PHASES);

            return (place === 0 ? evidence[half] : 0) +
                (kickReturns.includes(half) && place % returnHalves === 0
                    ? KICK_RETURN_EVIDENCE
                    : 0);
        };

        const getStartGain = (phase) =>
            (phase === mainPhase ? 0 : -START_OFF_MAIN_COST) +
            (startHalf !== null && mod(startHalf - phase, PHASES) === 0 ? SOUND_START : 0);

        // With the evidence for the old grid's last phrase, if it's a bar before the slip and is to
        // go (see phraseStartsFromPhases).
        const getSlipCost = (half, from, to) => {

            const last = evidence[half - 2];
            const lost = mod(half - 2 - from, PHASES) === 0 &&
                last < Continua.AnalysisGrid.SHORT_PHRASE_EVIDENCE
                ? last
                : 0;

            return SLIP_COST - SLIP_EVIDENCE * evidence[half] +
                (mod(to - from, PHASES) === PHASES - 2 ? BAR_SHORT_COST : 0) + lost;
        };

        /**
         * Gets a grid's total score.  Some of it must be on the main grid, which the whole track
         * favours.
         */
        const getTotal = (phases) => {

            if (!phases.includes(mainPhase)) return -Infinity;

            const slipCosts = getSlips(phases)
                .reduce((sum, half) => sum + getSlipCost(half, phases[half - 1], phases[half]), 0);

            return phases.reduce((sum, phase, half) => sum + getGain(half, phase), 0) +
                getStartGain(phases[0]) - slipCosts + MATCH_WEIGHT * matcher.getMatch(phases);
        };

        /**
         * Gets the grid with the best path through the track, by the evidence and how well each
         * half bar would match the others were they on the grid given (or, without one, by the
         * evidence alone).
         */
        const getPath = (phases) => {

            // Twice, as moving a half bar changes the others' matches with it as much as its own.
            const gains = phases && matcher.getGains(phases);
            const gainAt = (half, phase) =>
                getGain(half, phase) + (gains ? gains[half][phase] * MATCH_WEIGHT * 2 : 0);

            // By phase, and the half bars since the grid last slipped, up to a phrase, when it may
            // again.
            let states = getBarPhases(PHASES).map(phase => ({
                phase,
                since: PHASES,
                total: gainAt(0, phase) + getStartGain(phase),
                slip: null
            }));

            for (let half = 1; half < count; half++) {

                const to = mod(half, PHASES);
                const canSlip = half % 2 === 0 && half + PHASES <= count &&
                    evidence[half] >= MIN_SLIP_EVIDENCE;
                const next = new Map();

                const offer = (state) => {

                    const key = state.phase * (PHASES + 1) + state.since;

                    if (!(next.get(key)?.total >= state.total)) next.set(key, state);
                };

                for (const { phase, since, total, slip } of states) {

                    offer({
                        phase,
                        since: Math.min(PHASES, since + 1),
                        total: total + gainAt(half, phase),
                        slip
                    });

                    if (canSlip && since === PHASES && phase !== to) {

                        offer({
                            phase: to,
                            since: 0,
                            total: total - getSlipCost(half, phase, to) + gainAt(half, to),
                            slip: { half, from: phase, before: slip }
                        });
                    }
                }

                states = Array.from(next.values());
            }

            const best = states.reduce((x, y) => y.total > x.total ? y : x);
            const slips = [];
            let first = best.phase;

            for (let slip = best.slip; slip; slip = slip.before) {

                slips.unshift(slip.half);
                first = slip.from;
            }

            return toPhases(first, slips, count, PHASES);
        };

        return { getTotal, getPath };
    };

    /**
     * Gets the grid with one slip at a time added, taken out or moved, or its start changed, or all
     * of it moved, while that makes it better; or, once none does, two slips side by side moved
     * together, or two added, to another grid and back.
     */
    const improve = (phases, evidence, getTotal, PHASES) => {

        const count = evidence.length;
        const places = evidence.map((_, half) => half)
            .filter(half => half >= 2 && half % 2 === 0 && half + PHASES <= count &&
                evidence[half] >= MIN_SLIP_EVIDENCE);
        const given = getSlips(phases);
        let best = { phases, total: getTotal(phases) };

        for (let change = 0; change < MAX_CHANGES; change++) {

            const { phases: current } = best;
            const first = current[0];
            const slips = getSlips(current);
            const before = best;

            const tryGrid = (start, halves) => {

                if (halves.some((half, i) => i > 0 && half - halves[i - 1] < PHASES)) return;

                if (halves.some(half => evidence[half] < MIN_SLIP_EVIDENCE &&
                    !given.includes(half))) {

                    return;
                }

                const changed = toPhases(start, halves, count, PHASES);
                const total = getTotal(changed);

                if (total > best.total + 1e-6) best = { phases: changed, total };
            };

            const sorted = (halves) => halves.sort((x, y) => x - y);

            for (const phase of getBarPhases(PHASES)) {
                if (phase !== first) tryGrid(phase, slips);
            }

            for (let shift = -GRID_REACH; shift <= GRID_REACH; shift += 2) {

                const moved = slips.map(half => half + shift);

                if (shift && moved.every(half => half >= 2 && half + PHASES <= count)) {
                    tryGrid(mod(first + shift, PHASES), moved);
                }
            }

            for (const half of places) {
                if (!slips.includes(half)) tryGrid(first, sorted(slips.concat(half)));
            }

            slips.forEach((slip, i) => {

                const others = slips.filter(half => half !== slip);

                tryGrid(first, others);

                for (const half of places) {

                    const isBetween = half > (slips[i - 1] ?? 0) && half < (slips[i + 1] ?? count);

                    if (isBetween && half !== slip) tryGrid(first, sorted(others.concat(half)));
                }
            });

            if (best === before) {

                const strong = places.filter(half => evidence[half] >= MIN_PAIR_EVIDENCE &&
                    !slips.includes(half));

                for (const from of strong) {

                    if (mod(from - current[from], PHASES) === 0) continue;

                    for (const to of strong) {

                        const isSameGrid = to > from && current[to] === current[from] &&
                            !slips.some(half => half > from && half < to);

                        if (isSameGrid && mod(to - current[to], PHASES) === 0) {
                            tryGrid(first, sorted(slips.concat(from, to)));
                        }
                    }
                }

                for (let i = 0; i + 1 < slips.length; i++) {

                    for (let x = -PAIR_REACH; x <= PAIR_REACH; x += PHASES) {

                        for (let y = -PAIR_REACH; y <= PAIR_REACH; y += PHASES) {

                            const moved = slips.slice();

                            moved[i] += x;
                            moved[i + 1] += y;

                            if (moved[0] >= 2 && moved[moved.length - 1] + PHASES <= count) {
                                tryGrid(first, moved);
                            }
                        }
                    }
                }
            }

            if (best === before) break;
        }

        return best;
    };

    /**
     * Gets the best grid whose slips are all the same distance apart, as those of a song with a
     * short phrase at the end of every verse are, or null if there's none.  Slips added one at a
     * time may not lead to it, as they only fit the track once they're all there.
     */
    const getRegularGrid = (evidence, getTotal, PHASES) => {

        const count = evidence.length;
        const canSlip = (half) => half + PHASES <= count && evidence[half] >= MIN_REGULAR_EVIDENCE;
        let best = null;

        const tryGrids = (slips) => {

            for (const phase of getBarPhases(PHASES)) {

                // The first must be a slip from it.
                if (mod(slips[0], PHASES) === phase) continue;

                const phases = toPhases(phase, slips, count, PHASES);
                const total = getTotal(phases);

                if (!best || total > best.total) best = { phases, total };
            }
        };

        for (let distance = PHASES * MIN_REGULAR_PHRASES; distance * 2 < count; distance += 2) {

            // A whole number of phrases apart, the later ones wouldn't be slips.
            if (distance % PHASES === 0) continue;

            for (let start = 2; start < count; start += 2) {

                const slips = [];

                for (let half = start; canSlip(half); half += distance) {

                    slips.push(half);
                    if (slips.length >= MIN_REGULAR_SLIPS) tryGrids(slips);
                }
            }
        }

        return best;
    };

    /**
     * Gets the phrase grid with its slips where they fit the track best, if that's clearly better
     * than the one given.
     *
     * @param {number[]} phases - The grid as getPhrasePhases found it.  One that's half a bar off
     * the main grid anywhere is left as it is, as that's only so with strong evidence.
     * @param {object} track - evidence, each half bar's of starting a phrase; mainPhase, the phase
     * of the track's main grid; startHalf, the half bar the sound starts on, or null; kickReturns,
     * the half bars the kicks return on; phraseBeats, the beats in most of its phrases; and sounds,
     * the beats'.
     */
    const placeSlips = (phases, track) => {

        const { evidence, mainPhase, phraseBeats, sounds } = track;
        const count = evidence.length;
        const PHASES = phraseBeats / 2;

        if (phases.some(phase => mod(phase - mainPhase, 2) !== 0)) return phases;

        const matcher = Continua.AnalysisPhraseMatches.createMatcher(
            sounds,
            count,
            phraseBeats);
        const { getTotal, getPath } = createScorer({ ...track, matcher });
        const original = getTotal(phases);
        let best = { phases, total: original };

        // The grids that paths lead to from this one, each found by how well the track matches on
        // the last.
        const follow = (start) => {

            let current = start;

            for (let i = 0; i < MAX_PATHS; i++) {

                const next = getPath(current);
                const total = getTotal(next);

                if (total > best.total + 1e-6) best = { phases: next, total };
                if (current && next.every((phase, half) => phase === current[half])) break;

                current = next;
            }
        };

        for (const start of [
            phases, null, ...getBarPhases(PHASES).map(phase => new Array(count).fill(phase))
        ]) {

            follow(start);
        }

        // From the best of them, and from the grid as it was, as either may lead to a better one.
        for (const start of [best.phases, phases]) {

            const improved = improve(start, evidence, getTotal, PHASES);

            if (improved.total > best.total + 1e-6) best = improved;
        }

        const regular = getRegularGrid(evidence, getTotal, PHASES);

        if (regular && regular.total > best.total + 1e-6) {
            best = improve(regular.phases, evidence, getTotal, PHASES);
        }

        for (let round = 0; round < MAX_ROUNDS; round++) {

            const { total } = best;

            follow(best.phases);

            if (best.total <= total) break;

            best = improve(best.phases, evidence, getTotal, PHASES);
        }

        return best.total >= original + MIN_IMPROVEMENT ? best.phases : phases;
    };

    return { placeSlips };
})();
