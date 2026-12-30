/**
 * How sharply the sound attacks on the beats, and how much it thumps, to tell the kicks from the
 * off-beats.
 */
Continua.AnalysisKickMeasures = (() => {

    "use strict";

    const { toSeconds } = Continua.AnalysisNumbers;

    /**
     * Gets how sharply the whole band rises at the positions, on the whole: the mean of its log
     * energy's steepest rise over 2 milliseconds within reach (4, if left out) milliseconds of
     * each.
     */
    const getAttackSharpness = (envelopes, positions, reach = 4) => {

        const full = envelopes.full;
        let total = 0;

        for (const position of positions) {

            const centre = Math.round(toSeconds(position) * 1000);
            let steepest = 0;

            for (let ms = Math.max(1, centre - reach);
                ms <= Math.min(full.length - 2, centre + reach); ms++) {

                steepest = Math.max(steepest, full[ms + 1] - full[ms - 1]);
            }

            total += steepest;
        }

        return total / positions.length;
    };

    /**
     * Gets how much louder the low band is just after the positions than just before them, on the
     * whole, as it is where kicks start: the mean difference of its log energy.
     */
    const getThump = (envelopes, positions) => {

        const low = envelopes.low;
        const levelOver = (from, to) => {

            let sum = 0;

            for (let ms = from; ms < to; ms++) {
                sum += low[Math.max(0, Math.min(low.length - 1, ms))];
            }

            return sum / (to - from);
        };

        let total = 0;

        for (const position of positions) {

            const centre = Math.round(toSeconds(position) * 1000);

            total += levelOver(centre + 8, centre + 50) - levelOver(centre - 25, centre - 2);
        }

        return total / positions.length;
    };

    return { getAttackSharpness, getThump };
})();
