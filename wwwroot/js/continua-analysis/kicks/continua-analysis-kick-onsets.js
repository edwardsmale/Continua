/**
 * The track's loudness from moment to moment, low and high, and where in it a kick drum starts.
 */
Continua.AnalysisKickOnsets = (() => {

    "use strict";

    const { SAMPLE_RATE, SLICE_LENGTH } = Continua.AnalysisConstants;
    const { toSeconds } = Continua.AnalysisNumbers;

    // How far either side of a beat (in milliseconds) its kick's onset is looked for.
    const KICK_SEARCH_MS = 30;

    // How much the low band's log energy must rise over 4 milliseconds for a kick's onset: about
    // 4.5 times.
    const KICK_RISE = 1.5;

    // How far before the low band's onset (in milliseconds) a kick's attack, the click at its start
    // that the whole band hears first, is looked for, and how much the whole band's log energy
    // must rise over 2 milliseconds for one: about 1.6 times.
    const KICK_ATTACK_MS = 15;
    const KICK_ATTACK_RISE = 0.7;

    /**
     * Gets the log energy every millisecond of the low band (below about 120 Hz, the kick and
     * bass), averaged over five, and of the whole band, averaged over three, for the kicks'
     * attacks.
     */
    const getKickEnvelopes = (left, right) => {

        const step = SAMPLE_RATE / 1000;
        const frames = Math.floor(left.length / step);
        const sums = new Float64Array(frames + 1);
        const fullSums = new Float64Array(frames + 1);
        const k = 1 - Math.exp(-2 * Math.PI * 120 / SAMPLE_RATE);

        let lowPass1 = 0;
        let lowPass2 = 0;

        for (let f = 0; f < frames; f++) {

            let energy = 0;
            let fullEnergy = 0;
            const stop = Math.floor((f + 1) * step);

            for (let i = Math.floor(f * step); i < stop; i++) {

                const sample = right ? (left[i] + right[i]) * 0.5 : left[i];

                lowPass1 += k * (sample - lowPass1);
                lowPass2 += k * (lowPass1 - lowPass2);
                energy += lowPass2 * lowPass2;
                fullEnergy += sample * sample;
            }

            sums[f + 1] = sums[f] + energy;
            fullSums[f + 1] = fullSums[f] + fullEnergy;
        }

        const low = new Float32Array(frames);
        const full = new Float32Array(frames);

        for (let f = 0; f < frames; f++) {

            const from = Math.max(0, f - 2);
            const to = Math.min(frames, f + 3);

            low[f] = Math.log(1e-9 + (sums[to] - sums[from]) / (to - from));

            const fullFrom = Math.max(0, f - 1);
            const fullTo = Math.min(frames, f + 2);

            full[f] = Math.log(1e-9 +
                (fullSums[fullTo] - fullSums[fullFrom]) / (fullTo - fullFrom));
        }

        return { low, full };
    };

    /**
     * Gets where (in slices) a beat's kick starts, as the low band's steepest rise near it, and how
     * loud the low band gets just after, or null if there's no clear rise (or only at the edge of
     * the search, where it may be on its way to one further off).  Where the whole band rises
     * steeply a little before that, at the kick's attack, that's where it starts: as it's heard.
     */
    const findKickOnset = (envelopes, beat) => {

        const envelope = envelopes.low;

        const centre = Math.round(toSeconds(beat) * 1000);

        let bestRise = -Infinity;
        let bestMs = 0;

        for (let ms = centre - KICK_SEARCH_MS; ms <= centre + KICK_SEARCH_MS; ms++) {

            if (ms < 2 || ms + 2 >= envelope.length) continue;

            const rise = envelope[ms + 2] - envelope[ms - 2];

            if (rise > bestRise) {

                bestRise = rise;
                bestMs = ms;
            }
        }

        if (bestRise < KICK_RISE || Math.abs(bestMs - centre) >= KICK_SEARCH_MS - 2) return null;

        let level = -Infinity;

        for (let ms = bestMs; ms < Math.min(envelope.length, bestMs + 15); ms++) {
            level = Math.max(level, envelope[ms]);
        }

        // The attack: the whole band's steepest rise from a little before the low band's to just
        // after.
        const full = envelopes.full;
        let attackRise = -Infinity;
        let attackMs = bestMs;

        for (let ms = bestMs - KICK_ATTACK_MS; ms <= bestMs + 2; ms++) {

            if (ms < 1 || ms + 1 >= full.length) continue;

            const rise = full[ms + 1] - full[ms - 1];

            if (rise > attackRise) {

                attackRise = rise;
                attackMs = ms;
            }
        }

        const toSlices = (ms) => ms / 1000 * SAMPLE_RATE / SLICE_LENGTH;

        return {
            position: toSlices(bestMs),
            attack: attackRise >= KICK_ATTACK_RISE ? toSlices(attackMs) : null,
            level
        };
    };

    return {
        KICK_SEARCH_MS,
        KICK_RISE,
        KICK_ATTACK_RISE,
        getKickEnvelopes,
        findKickOnset
    };
})();
