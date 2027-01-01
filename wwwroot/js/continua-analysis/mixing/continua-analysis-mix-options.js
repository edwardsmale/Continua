/**
 * The other places that the track could be mixed in or out, as well as the left and right phrases,
 * which are the ones preferred (not in BeatMap); and what the music's doing at each.
 */
Continua.AnalysisMixOptions = (() => {

    "use strict";

    const { PHRASE_BEATS } = Continua.AnalysisConstants;
    const { round } = Continua.AnalysisNumbers;

    // The most there can be, with the one preferred: of mix-ins, those ending by the
    // LATE_MIX_IN_END'th beat, and later; and of mix-outs, those starting in the first half of the
    // track, for moving on early, and in the second.
    const MAX_MIX_INS = { early: 3, late: 1 };
    const MAX_MIX_OUTS = { early: 2, late: 4 };
    const LATE_MIX_IN_END = 192;

    // The beats that a mix-in must end between, and how many there must be after it.
    const FIRST_MIX_IN_END = 64;
    const LAST_MIX_IN_END = 256;
    const MIN_BEATS_AFTER_MIX_IN = 128;

    // How far past the last beat a mix-out may end, in beats, though never by more than half of it.
    const MAX_BEATS_PAST_END = 32;

    // How many beats apart they must start, and how good each must be, as a fraction of the best
    // of those in the same part of the track.
    const MIN_BEATS_APART = 32;
    const MIN_SCORE = 0.15;

    // How many beats after a mix its energyAfter is of.
    const BEATS_AFTER = 64;

    /**
     * Finds the other mix phrases, as a.otherLeftPhrases and a.otherRightPhrases, in order, and
     * adds to each, and to the left and right phrases, what the music's doing there (see
     * createDescribe).
     */
    const determineMixOptions = (a) => {

        const sounds = Continua.AnalysisSounds.getBeatSounds(a);
        const getLift = Continua.AnalysisLifts.createGetLift(sounds);
        const describe = createDescribe(sounds, getLift);
        const addDescriptions = (phrases) => phrases.map(phrase => Object.assign(
            phrase,
            describe(phrase.startIndex, phrase.stopIndex)));

        a.otherLeftPhrases = addDescriptions(getOtherLeftPhrases(a, sounds));
        a.otherRightPhrases = addDescriptions(getOtherRightPhrases(a, getLift));
        addDescriptions([a.leftPhrase, a.rightPhrase]);
    };

    // Those that end where the music changes, for that's when the track is left playing alone.
    const getOtherLeftPhrases = (a, sounds) => {

        const last = Math.min(LAST_MIX_IN_END, a.beats.length - MIN_BEATS_AFTER_MIX_IN);
        const options = getPhraseStarts(a)
            .filter(start => start >= 0)
            .map(start => ({ start, stop: getStop(a, start, last) }))
            .filter(({ stop }) => stop >= FIRST_MIX_IN_END && stop <= last)
            .map(option => ({
                ...option,
                score: Continua.AnalysisSounds.getSoundChange(sounds, option.stop, PHRASE_BEATS)
            }));

        return makePhrases(
            a,
            choose(options, a.leftPhrase, MAX_MIX_INS, ({ stop }) => stop > LATE_MIX_IN_END));
    };

    // Those that start where the spectrum changes, but not that end as the music lifts.
    const getOtherRightPhrases = (a, getLift) => {

        const numBeats = a.beats.length;
        const last = numBeats + MAX_BEATS_PAST_END;
        const getScore = (index) =>
            Math.max(0, Continua.AnalysisPhraseScores.getPh(a, index, 4)) +
            Math.max(0, Continua.AnalysisPhraseScores.getPh(a, index, 16));
        const options = getPhraseStarts(a)
            .filter(start => a.extendedBeats.get(start) > a.leftPhrase.stopPos)
            .map(start => ({ start, stop: getStop(a, start, last) }))
            .filter(({ start, stop }) => stop <= last && (start + stop) / 2 <= numBeats)
            .map(option => ({
                ...option,
                score: getScore(option.start) /
                    Continua.AnalysisLifts.getLiftCost(getLift(option.stop))
            }));

        return makePhrases(
            a,
            choose(options, a.rightPhrase, MAX_MIX_OUTS, ({ start }) => start >= numBeats / 2));
    };

    const getPhraseStarts = (a) => Continua.AnalysisMixPhrases.barIndexes(a).filter(index =>
        a.extendedBeats.has(index) && Continua.AnalysisGrid.isPhraseStart(a, index));

    // The beat that a mix starting on another ends on: 16 or 8 bars (see getMixLengths) after it,
    // the longest that ends on a phrase start, or else that ends by the last beat allowed.
    const getStop = (a, start, last) => {

        const stops = Continua.AnalysisMixPhrases.getMixLengths(a).map(length => start + length);

        return stops.find(stop => stop <= last && Continua.AnalysisGrid.isPhraseStart(a, stop)) ??
            stops.find(stop => stop <= last) ?? stops[stops.length - 1];
    };

    // The best of the options, as many as there can be in each part of the track with the phrase
    // preferred, and none too near another.
    const choose = (options, preferred, most, isLate) => {

        const chosen = [{ start: preferred.startIndex, stop: preferred.stopIndex }];

        for (const part of ["late", "early"]) {

            const isInPart = (option) => isLate(option) === (part === "late");
            const ranked = options.filter(isInPart).sort((x, y) => y.score - x.score);

            for (const option of ranked) {

                if (chosen.filter(isInPart).length >= most[part]) break;
                if (option.score <= 0 || option.score < ranked[0].score * MIN_SCORE) break;

                const isApart = chosen.every(({ start }) =>
                    Math.abs(option.start - start) >= MIN_BEATS_APART);

                if (isApart) chosen.push(option);
            }
        }

        return chosen.slice(1).sort((x, y) => x.start - y.start);
    };

    // Their tempo is fitted to the beats that they have, though they may end after the last.
    const makePhrases = (a, options) => options.map(({ start, stop }) => {

        const lastBeat = Math.min(stop, a.extendedLast);
        const phrase = Continua.AnalysisMixPhrases.makePhrase(
            a,
            start,
            lastBeat,
            lastBeat - start);

        return { ...phrase, stopIndex: stop };
    });

    /**
     * Gets a function that gets what the music's doing in a mix, for choosing one to suit:
     * - energy, how loud and full it is during the mix, as the fraction of the track's beats that
     * are less so, and energyAfter, after it (null if it ends too near the end of the track).
     * - lift, how much louder and fuller it gets where the mix ends (see createGetLift).
     * - repetition, how alike each 4 bars of the mix are to those before, up to 1 for the same.
     */
    const createDescribe = (sounds, getLift) => {

        const levels = sounds.map(bands =>
            bands.reduce((total, value) => total + value, 0) / bands.length);
        const { patterns, product } = Continua.AnalysisPhrasePatterns.getSoundPatterns(sounds);

        const getEnergy = (start, stop) => {

            const part = levels.slice(Math.max(0, start), Math.max(0, stop));

            if (part.length < PHRASE_BEATS / 2) return null;

            const level = part.reduce((total, value) => total + value, 0) / part.length;

            return round(levels.filter(value => value < level).length / levels.length, 2);
        };

        const getRepetition = (start, stop) => {

            let together = 0;
            let before = 0;
            let after = 0;

            for (let i = Math.max(0, start) + PHRASE_BEATS; i < stop; i++) {

                if (i >= patterns.length) break;

                together += product(patterns[i], patterns[i - PHRASE_BEATS]);
                before += product(patterns[i - PHRASE_BEATS], patterns[i - PHRASE_BEATS]);
                after += product(patterns[i], patterns[i]);
            }

            return before && after ? round(together / Math.sqrt(before * after), 2) : null;
        };

        return (start, stop) => ({
            energy: getEnergy(start, stop),
            energyAfter: getEnergy(stop, stop + BEATS_AFTER),
            lift: round(getLift(stop), 2),
            repetition: getRepetition(start, stop)
        });
    };

    return { determineMixOptions };
})();
