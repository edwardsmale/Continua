/**
 * Correcting an analysis's beats by hand where they've drifted from the music's: moving those from
 * a point on, or changing the tempo of a section; and having them start or end sooner or later.
 *
 * A drift can leave a beat missed, or one too many. Correcting it fills the gap, or takes the spare
 * one out, and then the downbeats and phrases after it are counted on from those before it (see
 * replaceBeats).
 *
 * As with Continua.Downbeats, nothing here changes the arrays it's given.
 */
Continua.BeatCorrections = (() => {

    "use strict";

    const BAR = 4;
    const PHRASE = 16;

    // How many beats either side of a section show what its tempo should be.
    const NEARBY = 64;

    // An interval further than this from the usual one, as a fraction of it, isn't one beat.
    const ODD_INTERVAL = 0.25;

    const getUsualInterval = (intervals) => {

        const sorted = intervals.slice().sort((a, b) => a - b);
        const median = sorted[sorted.length >> 1];
        const usual =
            intervals.filter(interval => Math.abs(interval - median) <= median * ODD_INTERVAL);

        return usual.reduce((sum, interval) => sum + interval, 0) / usual.length;
    };

    // The intervals after each of the beats from one index up to another.
    const getIntervals = (beats, from, to) => {

        const intervals = [];

        for (let i = Math.max(0, from); i < Math.min(beats.length - 1, to); i++) {
            intervals.push(beats[i + 1] - beats[i]);
        }

        return intervals;
    };

    // The beat length around a section, or its own, if there are too few beats around it.
    const getNearbyBeatLength = (beats, start, end) => {

        const around = getIntervals(beats, start - NEARBY, start)
            .concat(getIntervals(beats, end, end + NEARBY));

        return getUsualInterval(around.length >= BAR * 2
            ? around
            : getIntervals(beats, start, end));
    };

    // The beats to put between two times, evenly, for them to be about a beat length apart.
    const getBeatsBetween = (from, to, beatLength) => {

        const count = Math.max(1, Math.round((to - from) / beatLength));

        return Array.from(
            { length: count - 1 },
            (_item, i) => from + (to - from) * (i + 1) / count);
    };

    const getNearest = (indexes, index) => indexes.reduce(
        (nearest, other) => Math.abs(other - index) < Math.abs(nearest - index) ? other : nearest,
        indexes[0] ?? 0);

    /**
     * Gives an analysis new beats, which differ from its old ones only between the indexes start
     * and end (of the old ones).
     *
     * If there are now more or fewer there, the bars are counted on through them.  The downbeats
     * after them stay on the same beats if that keeps them in time with those before, as it does
     * where a bar had been made longer or shorter by hand to allow for the wrong beat.  Otherwise
     * they were a beat out because of it, so they're moved to where the count now puts them.
     */
    const replaceBeats = (analysis, start, end, beats) => {

        const change = beats.length - analysis.beats.length;
        const oldCount = analysis.beats.length;
        const oldDownbeats = Continua.Downbeats.getIndexes(analysis);
        const { mixIn, mixOut } = analysis;
        let getNewIndex = (index) => index;

        analysis.beats = beats;

        if (change) {

            const count = beats.length;
            const before = oldDownbeats.filter(index => index <= start);
            const after = oldDownbeats.filter(index => index >= end);

            // Where the bars are counted from.
            const downbeats = before.length
                ? before
                : oldDownbeats.filter(index => index < end).slice(0, 1);
            const last = downbeats.length ? downbeats[downbeats.length - 1] : null;

            const isInTime = (shift) => last === null || !after.length ||
                (after[0] + shift - last) % BAR === 0;

            const shift = !isInTime(change) && isInTime(0) ? 0 : change;
            const moved = after.map(index => index + shift)
                .filter(index => index < count && index > (last ?? -1));
            const next = moved.length ? moved[0] : count + BAR - 1;

            if (last === null) {

                for (let index = next % BAR; moved.length && index < next; index += BAR) {
                    downbeats.push(index);
                }
            }
            else {

                for (let index = last + BAR; index <= next - BAR; index += BAR) {
                    downbeats.push(index);
                }
            }

            for (const index of moved) {
                downbeats.push(index);
            }

            for (let index = downbeats[downbeats.length - 1] + BAR; index < count; index += BAR) {
                downbeats.push(index);
            }

            Continua.Downbeats.setIndexes(analysis, downbeats);

            getNewIndex = (index) => {

                // Those before the track's start move with its first beat, and those after its
                // end carry on from its last.
                if (start < 0) return index + shift;
                if (index <= start || end === oldCount && index >= count) return index;
                if (index >= end) return index + shift;

                return getNearest(downbeats, index);
            };

            const renumber = (list) => Array.from(new Set((list || []).map(getNewIndex)))
                .filter(index => index >= 0 && index < count);

            analysis.phraseStarts = renumber(analysis.phraseStarts);
            analysis.eightBarStarts = renumber(analysis.eightBarStarts);
        }

        for (const [key, point] of [["mixIn", mixIn], ["mixOut", mixOut]]) {
            if (point) Continua.Downbeats.movePoint(analysis, key, getNewIndex(point.beatIndex));
        }
    };

    // The tempo of the beats from one index to another, in BPM.
    const getBpm = (beats, from, to) => 60 * (to - from) / (beats[to] - beats[from]);

    const round = (bpm) => Math.round(bpm * 10000) / 10000;

    // Brings the tempos that mixes are matched by up to date, for the mix points that have beats in
    // a section that's changed, and the track's, which is its mix-out's.
    const updateBpms = (analysis, start, end) => {

        for (const key of ["mixIn", "mixOut"]) {

            const point = analysis[key];

            if (!point || point.beats < 1) continue;

            // The part of it that's in the track.
            const from = Math.max(0, point.beatIndex);
            const to = Math.min(point.beatIndex + point.beats, analysis.beats.length - 1);

            if (from >= end || to <= Math.max(start, from)) continue;

            const bpm = round(getBpm(analysis.beats, from, to));

            analysis[key] = { ...point, bpm };

            if (key === "mixOut") analysis.bpm = bpm;
        }

        const last = analysis.beats.length - 1;

        // One with no mix-out has the tempo of most of it.
        if (!analysis.mixOut && end - start > last / 2) {
            analysis.bpm = round(getBpm(analysis.beats, start, Math.min(end, last)));
        }
    };

    /**
     * Moves the beats from one on by seconds, leaving those before it.  Beats are added in a gap
     * that's left before them, or, if they're moved onto those before, the first of them go.
     */
    const shiftFrom = (analysis, index, seconds) => {

        const kept = analysis.beats.slice(0, index);
        let moved = analysis.beats.slice(index)
            .map(time => time + seconds)
            .filter(time => time >= 0);

        if (kept.length && moved.length) {

            const last = kept[kept.length - 1];
            const beatLength = getNearbyBeatLength(analysis.beats, index - 1, index);

            moved = moved.filter(time => time >= last + beatLength / 2);

            if (moved.length) {
                moved = getBeatsBetween(last, moved[0], beatLength).concat(moved);
            }
        }

        if (kept.length + moved.length < 2) return;

        replaceBeats(analysis, index - 1, index, kept.concat(moved));

        // Any now past the end of the track go. That's done apart, as it's not where the others are
        // renumbered from.
        const inTrack = analysis.beats.filter(time => time <= analysis.duration);

        if (inTrack.length < analysis.beats.length) {
            replaceBeats(analysis, inTrack.length - 1, analysis.beats.length, inTrack);
        }
    };

    // A section runs from the beat at the index start, which stays where it is, to the one at end,
    // which does too, or, if that's null, to the end of the track.
    const getSectionEnd = (analysis, end) => end ?? analysis.beats.length;

    /**
     * Gets a section's tempo, in BPM, or null if it has too few beats to have one. It's without its
     * last interval, where there are others, as that's what changing its tempo leaves uneven.
     */
    const getTempo = (analysis, start, end) => {

        const last = end === null ? analysis.beats.length - 1 : Math.max(start + 1, end - 1);
        const intervals = getIntervals(analysis.beats, start, last);

        return intervals.length ? 60 / getUsualInterval(intervals) : null;
    };

    /**
     * Changes a section's tempo by a number of BPM, from its first beat on, with its beats as even
     * or uneven as they were.  Beats are added or taken out at its end, to meet those after it.
     */
    const changeTempo = (analysis, start, end, change) => {

        const { beats } = analysis;
        const tempo = getTempo(analysis, start, end);

        if (!tempo || tempo + change < 20 || !change) return;

        const stop = getSectionEnd(analysis, end);
        const beatLength = 60 / (tempo + change);
        const ratio = tempo / (tempo + change);
        const first = beats[start];

        // Up to the next beat, or as far as the beats went before.
        const limit = end === null
            ? Math.min(analysis.duration, beats[beats.length - 1] + beatLength / 2)
            : beats[end] - beatLength / 2;
        const section = beats.slice(start, stop)
            .map(time => first + (time - first) * ratio)
            .filter((time, i) => i === 0 || time <= limit);
        const last = section[section.length - 1];

        const added = [];

        if (end === null) {

            for (let time = last + beatLength; time <= limit; time += beatLength) {
                added.push(time);
            }
        }
        else {

            for (const time of getBeatsBetween(last, beats[end], beatLength)) {
                added.push(time);
            }
        }

        const count = section.length + added.length;

        replaceBeats(
            analysis,
            start,
            stop,
            beats.slice(0, start).concat(section, added, beats.slice(stop)));
        updateBpms(analysis, start, start + count);
    };

    /**
     * Spaces a section's beats evenly between its first and the one that ends it, with as many as
     * the tempo around it needs, and a number more (or fewer).
     */
    const evenOut = (analysis, start, end, more) => {

        const { beats } = analysis;
        const span = beats[end] - beats[start];
        const usual = Math.round(span / getNearbyBeatLength(beats, start, end));
        const count = Math.max(1, usual + more);

        replaceBeats(
            analysis,
            start,
            end,
            beats.slice(0, start + 1).concat(
                getBeatsBetween(beats[start], beats[end], span / count),
                beats.slice(end)));
        updateBpms(analysis, start, start + count);
    };

    // Phrase starts every so many beats on from the last of them, or back from the first, where
    // there were no beats before.
    const addPhraseStarts = (list, length, count, addedAtStart, addedAtEnd) => {

        const starts = (list || []).slice();

        if (!starts.length) return starts;

        for (let index = starts[0] - length; index >= 0; index -= length) {
            if (index < addedAtStart) starts.unshift(index);
        }

        for (let index = starts[starts.length - 1] + length; index < count; index += length) {
            if (index >= count - addedAtEnd) starts.push(index);
        }

        return starts;
    };

    /**
     * Has the beats start sooner, by a number of beats, or end later, at the tempo of those there,
     * as far as the track goes; or, if the number's negative, start later or end sooner.  The bars
     * and phrases go on through those added.
     */
    const extend = (analysis, isAtStart, number) => {

        const { beats, duration } = analysis;
        const last = beats.length - 1;

        // There need to be some to go on from.
        if (last < 1 || beats.length + number < PHRASE) return;

        const added = [];
        const beatLength = getUsualInterval(isAtStart
            ? getIntervals(beats, 0, PHRASE)
            : getIntervals(beats, last - PHRASE, last));

        for (let i = 1; i <= number; i++) {

            const time = isAtStart ? beats[0] - i * beatLength : beats[last] + i * beatLength;

            if (time >= 0 && time <= duration) added.push(time);
        }

        if (isAtStart) {

            replaceBeats(
                analysis,
                -1,
                0,
                added.reverse().concat(beats.slice(Math.max(0, -number))));
        }
        else {

            const kept = beats.slice(0, beats.length + Math.min(0, number));

            replaceBeats(analysis, kept.length - 1, beats.length, kept.concat(added));
        }

        const phraseBeats = Continua.Downbeats.getPhraseBeats(analysis);
        const addPhrases = (list, length) => addPhraseStarts(
            list,
            length,
            analysis.beats.length,
            isAtStart ? added.length : 0,
            isAtStart ? 0 : added.length);

        analysis.phraseStarts = addPhrases(analysis.phraseStarts, phraseBeats);
        analysis.eightBarStarts = addPhrases(analysis.eightBarStarts, phraseBeats * 2);
    };

    return {
        extend,
        shiftFrom,
        getTempo,
        changeTempo,
        evenOut
    };
})();
