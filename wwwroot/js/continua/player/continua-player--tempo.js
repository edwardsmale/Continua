/**
 * How far tracks' speeds are changed for their tempos to match.
 */
Continua.PlayerTempo = (() => {

    "use strict";

    // The most a track's speed is changed to match another's.
    const MAX_RATE_CHANGE = 0.08;

    /**
     * Gets how far apart two tempos are for beat matching, as the rate change it takes, at the
     * same tempo or half or double it.
     */
    const tempoDistance = (fromBpm, toBpm) => Math.min(
        Math.abs(Math.log(fromBpm / toBpm)),
        Math.abs(Math.log(fromBpm / (toBpm * 2))),
        Math.abs(Math.log(fromBpm / (toBpm * 0.5))));

    /**
     * Gets the rate that makes the incoming track's tempo the outgoing one's, at the same tempo
     * or at half or double it, or null if none is within MAX_RATE_CHANGE.
     */
    const matchRate = (tempo, incomingBpm) => {

        let best = null;

        for (const multiple of [1, 2, 0.5]) {

            const rate = tempo / (incomingBpm * multiple);

            if (Math.abs(rate - 1) <= MAX_RATE_CHANGE &&
                (!best || Math.abs(rate - 1) < Math.abs(best.rate - 1))) {

                best = { rate, multiple };
            }
        }

        return best;
    };

    /**
     * Gets whether two tracks can be beat matched, from their analyses: whether the second's
     * tempo is within reach of the first's.
     */
    const canBeatmix = (fromAnalysis, toAnalysis) => {

        if (!fromAnalysis?.mixOut || !toAnalysis?.mixIn) return false;

        return !!matchRate(
            fromAnalysis.mixOut.bpm || fromAnalysis.bpm,
            toAnalysis.mixIn.bpm || toAnalysis.bpm);
    };

    return {
        MAX_RATE_CHANGE,
        tempoDistance,
        matchRate,
        canBeatmix
    };
})();
