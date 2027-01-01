/**
 * Continua's downbeats: which of an analysis's beats start a bar, and moving them, and the phrase
 * starts, by hand.
 *
 * An analysis's downbeats are every fourth beat from its firstDownbeat, unless they've been moved
 * from a point on by hand, for a track with a bar that's longer or shorter: it then has its
 * downbeats' indexes too, as downbeats.
 *
 * Nothing here changes the arrays it's given: an analysis is given new ones.
 */
Continua.Downbeats = (() => {

    "use strict";

    const BAR = 4;

    // The beats in a phrase, unless most of a track's are another length.
    const PHRASE = 16;

    const everyBarFrom = (first, count) => {

        const indexes = [];

        for (let index = first; index < count; index += BAR) {
            indexes.push(index);
        }

        return indexes;
    };

    /**
     * Gets the indexes of an analysis's (or a test case's expected results') downbeats, in order.
     */
    const getIndexes = (analysis) => analysis.downbeats ||
        everyBarFrom((analysis.firstDownbeat || 0) % BAR, analysis.beats.length);

    const getTimes = (analysis) => getIndexes(analysis).map(index => analysis.beats[index]);

    /**
     * Gives an analysis its downbeats, as a list only if they're not simply every fourth beat.
     */
    const setIndexes = (analysis, indexes) => {

        const isRegular = indexes.every((index, i) => index === indexes[0] + i * BAR);

        analysis.firstDownbeat = (indexes[0] || 0) % BAR;

        if (isRegular) {
            delete analysis.downbeats;
        }
        else {
            analysis.downbeats = indexes;
        }
    };

    // Downbeats moved by a number of beats, with bars added where that leaves room for them: at the
    // start of the track (or after the downbeats kept before them), and at its end.
    const moveAndFill = (kept, indexes, beats, count) => {

        const lastKept = kept.length ? kept[kept.length - 1] : -1;
        const moved = indexes.map(index => index + beats)
            .filter(index => index > lastKept && index < count);

        if (!moved.length) return kept.slice();

        if (kept.length) {

            while (moved[0] - lastKept >= BAR * 2) {
                moved.unshift(moved[0] - BAR);
            }
        }
        else {

            while (moved[0] >= BAR) {
                moved.unshift(moved[0] - BAR);
            }
        }

        return kept.concat(moved, everyBarFrom(moved[moved.length - 1] + BAR, count));
    };

    /**
     * Gets when a beat is, by its index, which may be before the track's first beat or after its
     * last, as if they went on.
     */
    const getBeatTime = (analysis, index) =>
        Continua.PlayerBeatLock.beatPosition(analysis.beats, index);

    // The lists of the other places that the track could be mixed in and out, as well as mixIn and
    // mixOut, which are the ones used.
    const OTHER_POINTS = { mixIn: "otherMixIns", mixOut: "otherMixOuts" };

    /**
     * Gets the places that the track could be mixed in or out ("mixIn" or "mixOut"), in order,
     * each as { point, isPreferred }, where the one preferred is the one used.
     */
    const getMixPoints = (analysis, key) => {

        const preferred = analysis[key];
        const points = (analysis[OTHER_POINTS[key]] || [])
            // The one preferred may have been moved onto one of them by hand.
            .filter(point => point.beatIndex !== preferred?.beatIndex)
            .map(point => ({ point, isPreferred: false }));

        if (preferred) points.push({ point: preferred, isPreferred: true });

        return points.sort((x, y) => x.point.time - y.point.time);
    };

    /**
     * Moves a mix point ("mixIn" or "mixOut") to a beat.  A mix-in can start before the track does,
     * and a mix-out end after it, by up to half its length, as that's when the other track is still
     * at full.  One moved further is brought back by whole bars.
     */
    const movePoint = (analysis, key, index) => {

        if (analysis[key]) analysis[key] = getMovedPoint(analysis, key, analysis[key], index);
    };

    const getMovedPoint = (analysis, key, point, index) => {

        const count = analysis.beats.length;
        const half = Math.floor(point.beats / 2);
        const lowest = key === "mixIn" ? -half : 0;
        const highest = key === "mixOut" ? count - half : count - 1;
        let beatIndex = index;

        while (beatIndex > highest) {
            beatIndex -= BAR;
        }

        while (beatIndex < lowest) {
            beatIndex += BAR;
        }

        return { ...point, beatIndex, time: getBeatTime(analysis, beatIndex) };
    };

    /**
     * Replaces each of the mix points, and the others there could be, with what a function makes
     * of it, given it and "mixIn" or "mixOut".
     */
    const mapMixPoints = (analysis, getNew) => {

        for (const [key, others] of Object.entries(OTHER_POINTS)) {

            if (analysis[key]) analysis[key] = getNew(analysis[key], key);

            if (analysis[others]) {
                analysis[others] = analysis[others].map(point => getNew(point, key));
            }
        }
    };

    /**
     * Moves the mix points, and the others there could be, each to the beat that a function gives
     * for the one it's on, or leaves it be if that's null.
     */
    const moveMixPoints = (analysis, getNewIndex) => mapMixPoints(analysis, (point, key) => {

        const index = getNewIndex(point.beatIndex);

        return index === null ? point : getMovedPoint(analysis, key, point, index);
    });

    /**
     * Gets the index of the beat a number of bars from another, by the downbeats, as not every bar
     * need have four beats.
     */
    const moveByBars = (downbeats, index, bars) => {

        const place = downbeats.indexOf(index);
        const moved = place + bars;
        const last = downbeats.length - 1;

        if (place === -1) return index + bars * BAR;

        // Before the first or after the last, and so off the track, if there's no such bar.
        if (moved < 0) return downbeats[0] + moved * BAR;
        if (moved > last) return downbeats[last] + (moved - last) * BAR;

        return downbeats[moved];
    };

    /**
     * Moves all of an analysis's downbeats by a number of beats, with its phrase starts and mix
     * points.
     */
    const shiftAll = (analysis, beats) => {

        const count = analysis.beats.length;
        const shift = (list) => (list || [])
            .map(index => index + beats)
            .filter(index => index >= 0 && index < count);

        setIndexes(analysis, moveAndFill([], getIndexes(analysis), beats, count));

        analysis.phraseStarts = shift(analysis.phraseStarts);
        analysis.eightBarStarts = shift(analysis.eightBarStarts);

        moveMixPoints(analysis, index => index + beats);
    };

    /**
     * Moves the downbeats from a beat on by a number of beats (-3 to 3), with the phrase starts and
     * mix points from there on, leaving those before it, so that the bar before them is longer or
     * shorter.
     */
    const shiftDownbeatsFrom = (analysis, from, beats) => {

        const count = analysis.beats.length;
        const downbeats = getIndexes(analysis);
        const shift = (list) => (list || [])
            .map(index => index >= from ? index + beats : index)
            .filter(index => index >= 0 && index < count);

        setIndexes(
            analysis,
            moveAndFill(
                downbeats.filter(index => index < from),
                downbeats.filter(index => index >= from),
                beats,
                count));

        analysis.phraseStarts = shift(analysis.phraseStarts);
        analysis.eightBarStarts = shift(analysis.eightBarStarts);

        moveMixPoints(analysis, index => index >= from ? index + beats : null);
    };

    /**
     * Gets the number of beats in most of an analysis's phrases.
     */
    const getPhraseBeats = ({ phraseStarts }) => {

        const counts = new Map();
        let usual = PHRASE;

        for (let i = 1; i < (phraseStarts?.length ?? 0); i++) {

            const length = phraseStarts[i] - phraseStarts[i - 1];

            counts.set(length, (counts.get(length) ?? 0) + 1);

            if (counts.get(length) > (counts.get(usual) ?? 0)) usual = length;
        }

        return usual;
    };

    /**
     * Moves the phrase starts from a beat on by a number of bars, leaving those before it, so that
     * the phrase before them is longer or shorter. One moved onto or past those before it goes, and
     * phrase starts are added, from the beat on, in a gap left two phrases or longer.
     */
    const shiftPhrasesFrom = (analysis, from, bars) => {

        const count = analysis.beats.length;
        const downbeats = getIndexes(analysis);
        const phraseBeats = getPhraseBeats(analysis);

        const shift = (list) => {

            const kept = (list || []).filter(index => index < from);
            const lastKept = kept.length ? kept[kept.length - 1] : -1;

            const moved = (list || [])
                .filter(index => index >= from)
                .map(index => moveByBars(downbeats, index, bars))
                .filter(index => index > lastKept && index < count);

            return { kept, moved };
        };

        const phrases = shift(analysis.phraseStarts);
        const eightBar = shift(analysis.eightBarStarts);
        const added = [];

        if (phrases.kept.length && phrases.moved.length) {

            const after = (index) => moveByBars(downbeats, index, phraseBeats / BAR);

            let next = after(phrases.kept[phrases.kept.length - 1]);

            for (; phrases.moved[0] - next >= phraseBeats; next = after(next)) {
                if (next >= from) added.push(next);
            }
        }

        analysis.phraseStarts = phrases.kept.concat(added, phrases.moved);
        analysis.eightBarStarts = eightBar.kept.concat(eightBar.moved);
    };

    return {
        getIndexes,
        getTimes,
        setIndexes,
        getBeatTime,
        getMixPoints,
        movePoint,
        mapMixPoints,
        moveMixPoints,
        moveByBars,
        shiftAll,
        getPhraseBeats,
        shiftDownbeatsFrom,
        shiftPhrasesFrom
    };
})();
