/**
 * Carries a steady section's tempo on through the beats beside it that have no clear kicks.
 */
Continua.AnalysisTempoCarrying = (() => {

    "use strict";

    const { maxOf } = Continua.AnalysisNumbers;

    const { SAMPLE_RATE, SLICE_LENGTH } = Continua.AnalysisConstants;

    // The tempo of a steady section of MIN_CARRIED_FROM_BEATS or more is carried beyond it (see
    // carrySteadyTempo) to MIN_CARRIED_BEATS or more, moved by up to MAX_CARRY_SHIFT_MS, where
    // MIN_CARRIED_ATTACK_SHARE of them then have an attack within CARRY_ATTACK_MS, and those are
    // CARRIED_SHARPER times as sharp as at the beats found.  It has to be that close, as in busy
    // music there's some attack within a few more of anywhere.
    const MIN_CARRIED_FROM_BEATS = 128;
    const MIN_CARRIED_BEATS = 32;
    const MAX_CARRY_SHIFT_MS = 25;
    const CARRY_ATTACK_MS = 2;
    const MIN_CARRIED_ATTACK_SHARE = 0.8;
    const CARRIED_SHARPER = 1.15;

    /**
     * Gets how sharp the attacks are (see getAttackSharpness) at each position with them all moved
     * by each number of milliseconds up to MAX_CARRY_SHIFT_MS either way, as a list of { shift,
     * rises }, the shift in slices.
     */
    const getShiftedAttacks = (envelopes, positions) => {

        const attacks = [];

        for (let ms = -MAX_CARRY_SHIFT_MS; ms <= MAX_CARRY_SHIFT_MS; ms++) {

            const shift = ms / 1000 * SAMPLE_RATE / SLICE_LENGTH;

            attacks.push({
                shift,
                rises: positions.map(position => Continua.AnalysisKickMeasures.getAttackSharpness(
                    envelopes,
                    [position + shift],
                    CARRY_ATTACK_MS))
            });
        }

        return attacks;
    };

    /**
     * Gets the beats with the tempo of the track's longest steady section carried to those before
     * or after it, where the attacks are clearly at that tempo rather than on those beats: as in an
     * intro whose loose bass line was taken for the kicks, though the rest of it keeps to the
     * tempo.  They may be a little earlier or later than the section's own would be, as where the
     * track was edited between them.
     */
    const carrySteadyTempo = (beats, envelopes) => {

        const sections = Continua.AnalysisSteadySections.getSteadySections(beats);

        if (!sections.length) return beats;

        const { points, line } = sections.reduce((longest, section) =>
            section.points.length > longest.points.length ? section : longest);

        if (points.length < MIN_CARRIED_FROM_BEATS) return beats;

        const result = beats.slice();

        const outside = [[0, points[0].x], [points[points.length - 1].x + 1, beats.length]];

        for (const [start, stop] of outside) {

            if (stop - start < MIN_CARRIED_BEATS) continue;

            const own = beats.slice(start, stop);
            const onLine = own.map((_, i) => line.at(start + i));
            const ownAttacks = getShiftedAttacks(envelopes, own);
            const lineAttacks = getShiftedAttacks(envelopes, onLine);
            const ownRises = ownAttacks[MAX_CARRY_SHIFT_MS].rises;

            // The run of beats that gains the most, however far the line's moved for it.
            let best = null;

            for (const { shift, rises } of lineAttacks) {

                let gain = 0;
                let from = 0;

                for (let i = 0; i < own.length; i++) {

                    if (gain <= 0) {

                        gain = 0;
                        from = i;
                    }

                    gain = Math.abs(onLine[i] + shift - own[i]) >
                        Continua.AnalysisSteadySections.STEADY_BEATS_TOLERANCE
                        ? 0
                        : gain + rises[i] - ownRises[i];

                    if (gain > (best?.gain || 0)) best = { gain, from, to: i + 1 };
                }
            }

            if (!best) continue;

            // On to the start or end of the track, if only a few beats are left.
            const isNear = (i) => Math.abs(onLine[i] - own[i]) <=
                Continua.AnalysisSteadySections.STEADY_BEATS_TOLERANCE;
            let { from, to } = best;

            while (start === 0 && from > 0 && best.from < MIN_CARRIED_BEATS && isNear(from - 1)) {
                from--;
            }

            while (stop === beats.length && to < own.length &&
                own.length - best.to < MIN_CARRIED_BEATS && isNear(to)) {

                to++;
            }

            // Measured against the beats as they are, but all moved to where they're best too: only
            // beats that don't keep to the attacks are to be moved, not those that are all a little
            // early or late.
            const getTotal = ({ rises }) => rises.slice(from, to)
                .reduce((sum, rise) => sum + rise, 0);
            const lineMost = maxOf(lineAttacks.map(getTotal));
            const ownMost = maxOf(ownAttacks.map(getTotal));

            // In the middle of the shifts that are about as good, as each is for a few
            // milliseconds.
            const good = lineAttacks.filter(attacks => getTotal(attacks) >= lineMost * 0.97);
            const { shift, rises } = good[good.length >> 1];
            const attackCount = rises.slice(from, to)
                .filter(rise => rise >= Continua.AnalysisKickOnsets.KICK_ATTACK_RISE).length;

            if (to - from < MIN_CARRIED_BEATS ||
                attackCount < (to - from) * MIN_CARRIED_ATTACK_SHARE ||
                lineMost < ownMost * CARRIED_SHARPER) {

                continue;
            }

            for (let i = from; i < to; i++) {
                result[start + i] = Math.max(0, onLine[i] + shift);
            }
        }

        return result;
    };

    return { carrySteadyTempo };
})();
