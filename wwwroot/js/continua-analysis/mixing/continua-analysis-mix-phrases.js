/**
 * The phrases the track can be mixed over: where they start, and their beat lengths, closely enough
 * for beat matching.
 */
Continua.AnalysisMixPhrases = (() => {

    "use strict";

    const { getAverage } = Continua.AnalysisNumbers;
    const { MIX_BEATS, PHRASE_BEATS } = Continua.AnalysisConstants;

    // The beat length that best fits the extended beats from the start index for numBeats.
    const determineBestBeatLength = (a, startIndex, numBeats) => {

        const startPos = a.extendedBeats.get(startIndex);
        const stopPos = a.extendedBeats.get(startIndex + numBeats);
        const rough = (stopPos - startPos) / numBeats;

        let best = rough;
        let lowest = Number.MAX_VALUE;

        for (let beatLength = rough - 1; beatLength < rough + 1; beatLength += 0.001) {

            let distance = 0;

            for (let i = 0; i < numBeats; i++) {

                const d = a.extendedBeats.get(startIndex + i) - (startPos + i * beatLength);

                distance += d * d;
            }

            if (distance < lowest) {

                lowest = distance;
                best = beatLength;
            }
        }

        return best;
    };

    // The extended beats' indexes that start bars: the downbeats, and every fourth beat before and
    // after them.
    const barIndexes = (a) => {

        const indexes = a.downbeats.slice();

        for (let ix = indexes[0] - 4; ix >= a.extendedFirst; ix -= 4) {
            indexes.unshift(ix);
        }

        for (let ix = indexes[indexes.length - 1] + 4; ix <= a.extendedLast; ix += 4) {
            indexes.push(ix);
        }

        return indexes;
    };

    // How many beats a phrase's beat length may be fitted to: a 4-bar phrase's 16 alone don't give
    // it to the 3 decimal places of BPM that beat matching needs.
    const FIT_BEATS = [64, 96, 128];

    // How much worse than the phrase's own beats' fit (as their root mean square distance from
    // it) more beats' may be and still be used: more than that, and they're not at one tempo, such
    // as beats filled in where there's no kick.
    const FIT_TOLERANCE = 1.25;

    /**
     * Gets the extended beats a phrase's beat length is fitted to: as many as FIT_BEATS allows that
     * still fit one tempo about as well as the phrase's own do, the phrase's and those after it,
     * and then before it, as far as there are beats (not in BeatMap, whose phrases were longer).
     */
    const getFitBeats = (a, startIndex, numBeats) => {

        const window = (count) => {

            let start = startIndex;
            let beats = numBeats;

            while (beats < count && a.extendedBeats.has(start + beats + 1)) {
                beats++;
            }

            while (beats < count && a.extendedBeats.has(start - 1)) {

                start--;
                beats++;
            }

            return { start, beats };
        };

        // The beats' root mean square distance from the best line through the first.
        const misfit = ({ start, beats }) => {

            const first = a.extendedBeats.get(start);
            let sumXY = 0;
            let sumXX = 0;

            for (let i = 1; i <= beats; i++) {

                sumXY += i * (a.extendedBeats.get(start + i) - first);
                sumXX += i * i;
            }

            const beatLength = sumXY / sumXX;
            let sum = 0;

            for (let i = 1; i <= beats; i++) {
                sum += (a.extendedBeats.get(start + i) - first - i * beatLength) ** 2;
            }

            return Math.sqrt(sum / beats);
        };

        // Measured against the phrase's own beats, which more beats mustn't fit much worse.
        const phrase = { start: startIndex, beats: numBeats };
        const limit = Math.max(misfit(phrase), 0.5) * FIT_TOLERANCE;

        const fitting = FIT_BEATS.filter(count => count > numBeats)
            .map(window)
            .filter(item => misfit(item) <= limit);

        return fitting.pop() || phrase;
    };

    const makePhrase = (a, startIndex, stopIndex, numBeats) => {

        const fit = getFitBeats(a, startIndex, numBeats);
        const beatLength = determineBestBeatLength(a, fit.start, fit.beats);
        const phrase = Continua.AnalysisPosBpm.create(
            beatLength,
            a.extendedBeats.get(startIndex),
            a.extendedBeats.get(stopIndex));
        const midPos = Continua.AnalysisPosBpm.getMidPos(phrase);

        return {
            startIndex,
            stopIndex,
            beatLength,
            startPos: phrase.startPos,
            stopPos: phrase.stopPos,
            firstHalfMelodyScore: Continua.AnalysisPhraseScores.getMelodyScore(
                a,
                phrase.startPos,
                midPos),
            secondHalfMelodyScore: Continua.AnalysisPhraseScores.getMelodyScore(
                a,
                midPos,
                phrase.stopPos),
            averageMagnitude: getAverage(
                a.fft.sliceMags,
                phrase.startPos,
                phrase.stopPos - phrase.startPos)
        };
    };

    // The lengths (in beats) a mix phrase is, 16 or 8 bars, the longer first, where the track's
    // phrases are 4 bars (see getMixLengths for those that aren't); and how many times
    // better the shorter must score to be taken, for the mix-in, and for the mix-out, which is
    // nearly always the longer.
    const MIX_LENGTHS = [64, 32];
    const SHORTER_MIX_IN_MARGIN = 1.035;
    const SHORTER_MIX_OUT_MARGIN = 1.25;

    /**
     * Gets the lengths (in beats) that the track's mix phrases should be, the longest first.  Where
     * its phrases aren't 4 bars, there's one: as many pairs of them as fit in 16 bars, such as 12
     * bars for 6-bar phrases.
     */
    const getMixLengths = ({ phraseBeats }) => {

        if (phraseBeats === PHRASE_BEATS) return MIX_LENGTHS;

        const pair = phraseBeats * 2;

        return [Math.floor(MIX_BEATS / pair) * pair];
    };

    /**
     * Gets where a mix phrase ending at a beat index starts: on the phrase start 16 or 8 bars (see
     * getMixLengths) before it where the 4-beat phrase score is highest, the longer unless the
     * shorter's is margin times better; or, if neither is one, on any phrase start 16 to 64
     * beats before it; or, with none, as BeatMap does, 16, 32, 48 or 64 beats before it, wherever
     * that score is highest.  Only where allowed (a function of the beat index) says it may.
     */
    const chooseMixStart = (a, stopIndex, margin, allowed) => {

        const best = (indexes) => {

            let bestIndex = null;
            let bestScore = 0;

            for (const index of indexes) {

                if (!allowed(index)) continue;

                const score = Continua.AnalysisPhraseScores.getPh(a, index, 4);

                if (bestIndex === null || score > bestScore + Math.abs(bestScore) * (margin - 1)) {

                    bestScore = score;
                    bestIndex = index;
                }
            }

            return bestIndex;
        };

        const onPhrases = [];
        const onBars = [];

        for (let length = 64; length >= 16; length -= 4) {

            if (Continua.AnalysisGrid.isPhraseStart(a, stopIndex - length)) {
                onPhrases.push(stopIndex - length);
            }

            if (length % 16 === 0) onBars.push(stopIndex - length);
        }

        const wholeLengths = onPhrases.filter(index =>
            getMixLengths(a).includes(stopIndex - index));

        return best(wholeLengths) ?? best(onPhrases) ?? best(onBars) ?? stopIndex - MIX_BEATS;
    };

    return {
        barIndexes,
        makePhrase,
        SHORTER_MIX_IN_MARGIN,
        SHORTER_MIX_OUT_MARGIN,
        getMixLengths,
        chooseMixStart
    };
})();
