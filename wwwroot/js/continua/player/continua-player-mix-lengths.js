/**
 * How long a beatmix is, and where in each track it starts, by how regular the tracks' phrases are
 * there.
 *
 * A mix is as long as the tracks' mix-out and mix-in, 8 or 16 bars, where the phrases of both are
 * regular: 4 bars each, at a steady tempo.  Where they stay so for longer, it's twice that length;
 * and where they don't, it's cut to a stretch of 8 or 4 bars that is regular, if there is one, so
 * that the tracks' phrases don't fall out of step.
 */
Continua.PlayerMixLengths = (() => {

    "use strict";

    const { beatPosition } = Continua.PlayerBeatLock;

    const PHRASE = 16;

    // The longest mix: 32 bars.
    const MAX_BEATS = 128;

    // How far (as a share of the usual beat) a beat's length may be from the usual one, and the
    // share of the beats that may be further, for the tempo to be steady.
    const BEAT_TOLERANCE = 0.06;
    const MAX_UNSTEADY = 0.1;

    const isSteady = (beats, from, to) => {

        const lengths = [];

        for (let index = from; index < to; index++) {
            lengths.push(beats[index + 1] - beats[index]);
        }

        if (!lengths.length) return true;

        const usual = lengths.slice().sort((x, y) => x - y)[lengths.length >> 1];

        return lengths.filter(length => Math.abs(length / usual - 1) > BEAT_TOLERANCE).length <=
            lengths.length * MAX_UNSTEADY;
    };

    /**
     * Gets a value indicating whether a stretch of a track, from a beat index and for a number of
     * beats, is regular: its tempo steady, and a phrase starting on its first beat and every 16
     * beats after, and nowhere between.  Any of it beyond the track's beats is ignored.
     */
    const isRegular = (analysis, from, count) => {

        const first = Math.max(0, from);
        const end = Math.min(analysis.beats.length, from + count);
        const starts = analysis.phraseStarts.filter(index => index >= first && index < end);
        const expected = [];

        for (let index = from; index < end; index += PHRASE) {
            if (index >= first) expected.push(index);
        }

        return starts.length === expected.length &&
            starts.every((index, i) => index === expected[i]) &&
            isSteady(analysis.beats, first, Math.min(end, analysis.beats.length - 1));
    };

    // A whole number of bars: of 2 bars, for a mix of 4 or more.
    const wholeBars = (beats) => beats >= PHRASE
        ? Math.floor(beats / 8) * 8
        : Math.floor(beats / 4) * 4;

    // The last phrase start that a regular stretch of a number of beats starts on, between two beat
    // indexes, or null.
    const lastRegularStart = (analysis, from, to, count) => {

        const starts = analysis.phraseStarts.filter(index => index >= from && index <= to &&
            isRegular(analysis, index, count));

        return starts.length ? starts[starts.length - 1] : null;
    };

    // The beats of a mix-in, in whole bars, that are before its track starts.
    const getSilentBeats = (mixIn) => Math.max(0, Math.ceil(-mixIn.beatIndex / 4) * 4);

    /**
     * Gets the spans two tracks could be mixed over, the best first: each has its beats (the
     * outgoing track's), and the beat indexes and times (seconds into each track) that it starts at
     * in each: outIndex and outTime, inIndex and inTime.
     *
     * The incoming track has a beat for each of the outgoing one's, or half or twice as many, by
     * the multiple.
     */
    const getSpans = (outgoing, incoming, multiple) => {

        const { mixOut } = outgoing;
        const { mixIn } = incoming;
        const outStart = mixOut.beatIndex;
        const inStart = mixIn.beatIndex;
        const usual = wholeBars(Math.min(mixOut.beats, Math.floor(mixIn.beats * multiple), 64));
        const spans = [];

        const add = (beats, outIndex, inIndex) => spans.push({
            beats,
            outIndex,
            inIndex,
            outTime: outIndex === outStart ? mixOut.time : beatPosition(outgoing.beats, outIndex),
            inTime: inIndex === inStart ? mixIn.time : beatPosition(incoming.beats, inIndex)
        });

        const isRegularIn = (outIndex, inIndex, beats) => isRegular(outgoing, outIndex, beats) &&
            isRegular(incoming, inIndex, beats / multiple);

        // Twice as long, started earlier in both tracks as far as there's room, and otherwise ended
        // later.
        const long = usual * 2;

        if (multiple === 1 && usual >= 32 && usual % PHRASE === 0 && long <= MAX_BEATS) {

            const earliestOut = outgoing.mixIn
                ? outgoing.mixIn.beatIndex + outgoing.mixIn.beats
                : 0;

            for (let before = usual; before >= 0; before -= PHRASE) {

                const outIndex = outStart - before;
                const inIndex = inStart - before;

                if (outIndex < earliestOut || inIndex < 0) continue;

                if (outIndex + long >= outgoing.beats.length ||
                    inIndex + long >= incoming.beats.length) {

                    continue;
                }

                if (isRegularIn(outIndex, inIndex, long)) add(long, outIndex, inIndex);
            }
        }

        if (isRegularIn(outStart, inStart, usual)) add(usual, outStart, inStart);

        // Shorter, as late in the mix-out and the mix-in as is regular.
        for (const beats of [32, 16]) {

            if (beats >= usual) continue;

            const outIndex = lastRegularStart(outgoing, outStart, outStart + usual - beats, beats);
            const inIndex = lastRegularStart(
                incoming,
                inStart,
                inStart + (usual - beats) / multiple,
                beats / multiple);

            if (outIndex !== null && inIndex !== null) add(beats, outIndex, inIndex);
        }

        // With nowhere regular, as short as can be, from when the incoming track's playing.
        if (usual >= 8) {

            const beats = Math.min(usual, PHRASE);
            const late = Math.min(getSilentBeats(mixIn) * multiple, usual - beats);

            add(beats, outStart + late, inStart + late / multiple);
        }

        return spans;
    };

    /**
     * Gets the beats, and the incoming track's start, of a mix from a phrase start (or a bar) in
     * the outgoing track that isn't its mix-out, up to a number of beats, or null if there's no
     * room for one.
     */
    const getSpanFrom = (outgoing, incoming, multiple, outIndex, maxBeats) => {

        const { mixIn } = incoming;
        const usual = wholeBars(Math.min(maxBeats, Math.floor(mixIn.beats * multiple), 64));

        if (usual < 8) return null;

        const isUsualRegular = isRegular(outgoing, outIndex, usual) &&
            isRegular(incoming, mixIn.beatIndex, usual / multiple);

        if (isUsualRegular) return { beats: usual, inTime: mixIn.time };

        return {
            beats: Math.min(usual, PHRASE),
            inTime: beatPosition(incoming.beats, mixIn.beatIndex + getSilentBeats(mixIn))
        };
    };

    return { MAX_BEATS, isRegular, getSpans, getSpanFrom };
})();
