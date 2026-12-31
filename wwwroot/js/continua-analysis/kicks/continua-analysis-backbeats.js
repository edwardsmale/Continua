/**
 * How much of a backbeat there is: a snare on every other beat.
 */
Continua.AnalysisBackbeats = (() => {

    "use strict";

    const { SAMPLE_RATE } = Continua.AnalysisConstants;
    const { toSeconds } = Continua.AnalysisNumbers;

    // The band (in Hz) that a snare's body is in.
    const SNARE_LOW = 180;
    const SNARE_HIGH = 500;

    // The band (in Hz) that a snare's rattle and a clap are in, clear of the kick and most of the
    // hi-hats.
    const CLAP_LOW = 1500;
    const CLAP_HIGH = 5000;

    // How often its loudness is measured, and how many of those either side of a beat its snare's
    // attack may be.
    const FRAMES_PER_SECOND = 100;
    const REACH = 3;

    // The least rise that counts towards where the attacks are, and how much they must agree on
    // it, from 0 (not at all) to 1.
    const MIN_ATTACK = 0.7;
    const MIN_TOGETHER = 0.4;

    // Gets the log energy of a band every hundredth of a second.
    const getLevels = (left, right, low, high) => {

        const step = SAMPLE_RATE / FRAMES_PER_SECOND;
        const levels = new Float32Array(Math.floor(left.length / step));
        const lowFactor = 1 - Math.exp(-2 * Math.PI * low / SAMPLE_RATE);
        const highFactor = 1 - Math.exp(-2 * Math.PI * high / SAMPLE_RATE);

        let high1 = 0;
        let high2 = 0;
        let low1 = 0;
        let low2 = 0;

        for (let f = 0; f < levels.length; f++) {

            let energy = 0;

            for (let i = f * step; i < (f + 1) * step; i++) {

                const sample = right ? (left[i] + right[i]) * 0.5 : left[i];

                // Below the band's top, and then without what's below its bottom.
                high1 += highFactor * (sample - high1);
                high2 += highFactor * (high1 - high2);
                low1 += lowFactor * (high2 - low1);
                low2 += lowFactor * (high2 - low1 - low2);

                const value = high2 - low1 - low2;

                energy += value * value;
            }

            levels[f] = Math.log(1e-7 + energy / step);
        }

        return levels;
    };

    /**
     * Gets how much the snare's band rises, in log energy, every hundredth of a second.
     */
    const getSnareAttacks = (left, right) => {

        const levels = getLevels(left, right, SNARE_LOW, SNARE_HIGH);

        return levels.map((level, f) => f < 2
            ? 0
            : Math.max(0, level - Math.min(levels[f - 1], levels[f - 2])));
    };

    // Gets the most there is around a beat (in slices).
    const getMostAround = (values, beat) => {

        const centre = Math.round(toSeconds(beat) * FRAMES_PER_SECOND);
        let most = -Infinity;

        for (let f = Math.max(0, centre - REACH); f <= centre + REACH && f < values.length; f++) {
            most = Math.max(most, values[f]);
        }

        return most;
    };

    /**
     * Gets how clearly the snares or claps are on beats 2 and 4 of the bar throughout the track, by
     * how much louder (in log energy) the quieter of those is than the louder of beats 1 and 3:
     * more than 0 with the downbeats on even beats, less than 0 with them on odd ones, and 0 if
     * it's not clear.
     */
    const getBackbeatSide = (beats, left, right) => {

        const levels = getLevels(left, right, CLAP_LOW, CLAP_HIGH);
        const totals = [0, 0, 0, 0];
        const counts = [0, 0, 0, 0];

        beats.forEach((beat, i) => {

            const level = getMostAround(levels, beat);

            if (level === -Infinity) return;

            totals[i % 4] += level;
            counts[i % 4]++;
        });

        const [first, second, third, fourth] = totals.map((total, i) => total / (counts[i] || 1));

        return Math.max(0, Math.min(second, fourth) - Math.max(first, third)) -
            Math.max(0, Math.min(first, third) - Math.max(second, fourth));
    };

    /**
     * Gets how far (in beats, up to an eighth either way) the attacks in a stretch are from the
     * sixteenths of a line of beats, or null if they're not together enough to tell.
     */
    const getOffset = (attacks, line, fromBeat, toBeat) => {

        const toFrame = (beat) => toSeconds(line.at(beat)) * FRAMES_PER_SECOND;
        const start = toFrame(0);
        const beatLength = toFrame(1) - start;

        let x = 0;
        let y = 0;
        let total = 0;

        for (let f = Math.max(0, Math.floor(toFrame(fromBeat))); f < toFrame(toBeat); f++) {

            const attack = Math.max(0, (attacks[f] || 0) - MIN_ATTACK);
            const angle = 2 * Math.PI * 4 * (f - start) / beatLength;

            x += attack * Math.cos(angle);
            y += attack * Math.sin(angle);
            total += attack;
        }

        if (!total || Math.hypot(x, y) < total * MIN_TOGETHER) return null;

        return Math.atan2(y, x) / (2 * Math.PI * 4);
    };

    /**
     * Gets how much stronger the snare's attacks are on every other one of some beats (in slices)
     * than on those between, whichever they are.
     */
    const getBackbeat = (attacks, beats) => {

        let difference = 0;

        beats.forEach((beat, i) => {

            const most = Math.max(0, getMostAround(attacks, beat));

            difference += i % 2 ? -most : most;
        });

        return Math.abs(difference) / (beats.length / 2);
    };

    return { getBackbeatSide, getSnareAttacks, getOffset, getBackbeat };
})();
