/**
 * Which way a long beatmix goes from one track to the other, by what the two sound like there. They
 * are:
 *
 * - blend: a crossfade, with the bass swapped half way.
 * - filter: the incoming track comes in through a high-pass filter, which drops where the track
 *   itself lifts.
 * - stabs: only the incoming track's stabs (of a voice, or an instrument) are heard, until half
 *   way.
 * - cuts: hard cuts from one track to the other and back, more and more of them the incoming one's.
 *
 * What the tracks sound like is from their waveforms' overviews, so nothing more is stored for it.
 */
Continua.PlayerMixStyles = (() => {

    "use strict";

    const { beatPosition } = Continua.PlayerBeatLock;

    const BAR = 4;
    const PHRASE = 16;

    // How many times louder than usual, in the middle and treble, a stab is; how long (in half
    // beats) one may be, as more is a change in the music; how many there must be; and the most of
    // the time they may take.
    const STAB_LOUDNESS = 1.6;
    const MAX_STAB_HALVES = 8;
    const MIN_STABS = 3;
    const MAX_STAB_SHARE = 0.4;

    // How loud the incoming track must be, to the outgoing one, to cut to: in a typical bar, and in
    // every bar.
    const CUT_LEVEL = 0.6;
    const CUT_MIN_LEVEL = 0.35;

    // The styles, the least recently used first.
    let styles = ["stabs", "cuts", "filter", "blend"];

    const median = (values) => values.slice().sort((x, y) => x - y)[values.length >> 1] ?? 0;

    const mean = (values) => values.reduce((sum, value) => sum + value, 0) / (values.length || 1);

    /**
     * Gets a track's loudness in each of a number of steps, of a number of beats each, from a beat
     * index: all of it, its bass, and the rest of it.
     */
    const getLevels = (analysis, first, count, stepBeats) => {

        const { beats, overview, overviewRate } = analysis;
        const columns = overview.length / 4;
        const levels = [];

        for (let i = 0; i < count; i++) {

            const from = Math.max(
                0,
                Math.round(beatPosition(beats, first + i * stepBeats) * overviewRate));
            const to = Math.min(
                columns,
                Math.max(
                    from + 1,
                    Math.round(beatPosition(beats, first + (i + 1) * stepBeats) * overviewRate)));
            const level = { all: 0, bass: 0, rest: 0 };

            for (let c = from; c < to; c++) {

                // The overview has the square root of the amplitude.
                const amplitude = (overview[c * 4] / 255) ** 2 / (to - from);
                const bass = overview[c * 4 + 1] / 255;

                level.all += amplitude;
                level.bass += amplitude * bass;
                level.rest += amplitude * (1 - bass);
            }

            levels.push(level);
        }

        return levels;
    };

    /**
     * Gets the incoming track's stabs in the first half of a mix, each { from, to } in beats from
     * its start, or null if there aren't some that stand out.
     */
    const findStabs = (incoming, inIndex, beats) => {

        const count = beats;
        const levels = getLevels(incoming, inIndex, count, 0.5).map(level => level.rest);

        // What's usual on the beat and off it are measured separately, as hi-hats are often only
        // off it.
        const usual = [0, 1].map(parity => median(levels.filter((_, i) => i % 2 === parity)));
        const loudest = Ren.ArrayUtils.maxValue(levels);
        const isLoud = levels.map((level, i) => level > usual[i % 2] * STAB_LOUDNESS &&
            level > loudest * 0.3);
        const stabs = [];

        for (let i = 0; i < count; i++) {

            if (!isLoud[i]) continue;

            const start = i;

            // A half beat's dip doesn't end one.
            while (i + 1 < count && (isLoud[i + 1] || isLoud[i + 2])) {
                i++;
            }

            const halves = Math.max(2, i + 1 - start);

            // The last bar is where the track is brought in.
            if (halves <= MAX_STAB_HALVES && start + halves <= count - BAR * 2) {
                stabs.push({ from: start / 2, to: (start + halves) / 2 });
            }
        }

        // Those that run into one another are one.
        const joined = [];

        for (const stab of stabs) {

            const last = joined[joined.length - 1];

            if (last && stab.from - last.to < 0.5) {
                last.to = Math.max(last.to, stab.to);
            }
            else {
                joined.push(stab);
            }
        }

        const share = joined.reduce((sum, stab) => sum + stab.to - stab.from, 0) / (beats / 2);

        return joined.length >= MIN_STABS && share <= MAX_STAB_SHARE ? joined : null;
    };

    // The beat of the mix, a phrase start from half to three quarters of the way through, at which
    // the incoming track lifts the most, its bass above all.
    const findDrop = (incoming, inIndex, beats) => {

        const levels = getLevels(incoming, inIndex, beats, 1).map(level => level.all + level.bass);
        let drop = beats / 2;
        let highest = 0;

        for (let beat = beats / 2; beat <= beats * 3 / 4; beat += PHRASE) {

            const rise = mean(levels.slice(beat, beat + 8)) - mean(levels.slice(beat - 8, beat));

            if (rise > highest) {

                highest = rise;
                drop = beat;
            }
        }

        return drop;
    };

    // Gets a value indicating whether the incoming track is as full as the outgoing one, for
    // cutting between them.
    const canCut = (outgoing, outIndex, incoming, inIndex, beats) => {

        const outLevels = getLevels(outgoing, outIndex, beats / BAR, BAR);
        const inLevels = getLevels(incoming, inIndex, beats / BAR, BAR);

        return ["all", "bass"].every(key => {

            const usual = median(outLevels.map(level => level[key]));
            const ratios = inLevels.map(level => level[key] / (usual || 1));

            return median(ratios) >= CUT_LEVEL && Ren.ArrayUtils.minValue(ratios) >= CUT_MIN_LEVEL;
        });
    };

    // Which track's heard in each bar of a phrase (1 is the incoming one), in each quarter of the
    // mix.
    const CUT_BARS = [
        [0, 0, 0, 1],
        [0, 1, 0, 1],
        [1, 0, 1, 1],
        [1, 1, 1, 0]
    ];

    // The beats at which a mix of cuts goes from one track to the other: to the incoming one first,
    // and then by turns.
    const getCuts = (beats) => {

        const cuts = [];
        let isIncoming = 0;

        for (let beat = 0; beat < beats; beat += BAR) {

            // The incoming track's own from the last phrase on.
            const heard = beat >= beats - PHRASE
                ? 1
                : CUT_BARS[Math.floor(beat / beats * 4)][beat % PHRASE / BAR];

            if (heard !== isIncoming) cuts.push(beat);

            isIncoming = heard;
        }

        return cuts;
    };

    /**
     * Chooses the style of a mix over a span (see Continua.PlayerMixLengths), with its stabs, drop
     * or cuts, in beats from the mix's start: of those that suit the tracks, the least recently
     * used.
     */
    const choose = (outgoing, incoming, span) => {

        if (!outgoing.overview || !incoming.overview) return { style: "blend" };

        const { outIndex, inIndex, beats } = span;

        for (const style of styles) {

            if (style === "blend") return { style };
            if (style === "filter") return { style, drop: findDrop(incoming, inIndex, beats) };

            if (style === "cuts" && canCut(outgoing, outIndex, incoming, inIndex, beats)) {
                return { style, cuts: getCuts(beats) };
            }

            if (style === "stabs") {

                const stabs = findStabs(incoming, inIndex, beats);

                if (stabs) return { style, stabs };
            }
        }

        return { style: "blend" };
    };

    /**
     * Notes that a style has been used, so that the next long mix is in another.
     */
    const markUsed = (style) => styles = [...styles.filter(item => item !== style), style];

    return { choose, markUsed, findStabs, findDrop, canCut, getCuts };
})();
