/**
 * Which of a phrase's beats most of the track's phrases start on.
 */
Continua.AnalysisPhrasePlace = (() => {

    "use strict";

    const { PHRASE_BEATS, SAMPLE_RATE, SLICE_LENGTH } = Continua.AnalysisConstants;
    const { maxOf, mod } = Continua.AnalysisNumbers;

    // The numbers of beats of the phrase scores that are evidence of the phrase grid.
    const GRID_PHRASE_SCORES = [8, 16];

    // What it counts for a phrase grid, in standard deviations of the music's evidence, that the
    // sound starts on one of its phrases, or on one of its downbeats; and that BeatMap's downbeats
    // are its downbeats.  Tracks nearly always start on a phrase, whether or not they start with a
    // beat.
    const START_ON_PHRASE = 5;
    const START_ON_DOWNBEAT = 2;
    const BEATMAP_DOWNBEAT = 1;

    // What it counts that the snares or claps are on a grid's beats 2 and 4, and how much louder
    // they must be there (see getBackbeatSide) for any of that, and for all of it.  Less than that
    // is no guide, as other sounds may make as much of a difference.
    const BACKBEAT = 7;
    const MIN_BACKBEAT = 0.35;
    const CLEAR_BACKBEAT = 0.7;

    // How much quieter than the track on the whole (in decibels) its sound may start, and how far
    // (in beats) from a beat, for it to have started on that beat.
    const START_LEVEL = -35;
    const START_TOLERANCE = 0.15;

    /**
     * Gets the beats' mean value at each place in a phrase, counting from beat 0, in standard
     * deviations from the places' mean.
     */
    const getPhrasePlaceScores = (values, phraseBeats) => {

        const totals = new Array(phraseBeats).fill(0);
        const counts = new Array(phraseBeats).fill(0);

        values.forEach((value, index) => {

            totals[index % phraseBeats] += value;
            counts[index % phraseBeats]++;
        });

        const means = totals.map((total, place) => total / (counts[place] || 1));
        const mean = means.reduce((sum, value) => sum + value, 0) / phraseBeats;
        const deviation = Math.sqrt(means.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
            phraseBeats) || 1;

        return means.map(value => (value - mean) / deviation);
    };

    /**
     * Gets the beat index (before beat 0, if it's negative) that the track's sound starts on, or
     * null if it doesn't start on one.
     */
    const getStartBeat = (a, left, right) => {

        const block = Math.round(SAMPLE_RATE / 100);
        const energies = [];

        for (let start = 0; start + block <= left.length; start += block) {

            let energy = 0;

            for (let i = start; i < start + block; i++) {

                const sample = right ? (left[i] + right[i]) * 0.5 : left[i];

                energy += sample * sample;
            }

            energies.push(energy);
        }

        const threshold = energies.reduce((sum, energy) => sum + energy, 0) / energies.length *
            Math.pow(10, START_LEVEL / 10);
        const first = energies.findIndex(energy => energy > threshold);

        if (first === -1) return null;

        const position = first * block / SLICE_LENGTH;

        // Within the beats, or before them at the first beats' length.
        const beatLength = (a.beats[PHRASE_BEATS] - a.beats[0]) / PHRASE_BEATS;
        const beat = (position - a.beats[0]) / beatLength;
        const nearest = Math.round(beat);

        return Math.abs(beat - nearest) <= START_TOLERANCE ? nearest : null;
    };

    /**
     * Gets which beat of the first phrase's length starts a phrase (and so which are downbeats
     * too): the one with the most evidence for phrases of that length from it on.  That's the
     * section changes on their starts, and the phrase scores there; the sound starting on one; the
     * kicks returning on one or halfway through one (see getKickReturns); the snares being on
     * the second and fourth beats of the bar; and BeatMap's downbeat, beat 0.  It's all from the
     * whole track, as any one section change may be a bar or more from a phrase's start: a fill
     * before it, or an instrument coming in part of the way through.
     */
    const choosePhrasePlace = (a, sounds, startBeat, kickReturns, backbeatSide) => {

        const { phraseBeats } = a;
        const returnBeats = Continua.AnalysisPhraseLengths.getReturnBeats(phraseBeats);

        const scores = new Array(phraseBeats).fill(0);
        const add = (values) => {
            getPhrasePlaceScores(values, phraseBeats).forEach((score, place) => {
                scores[place] += score;
            });
        };

        for (const width of Continua.AnalysisSounds.SECTION_WIDTHS) {
            add(Continua.AnalysisSounds.getSectionChanges(sounds, width));
        }

        for (const numBeats of GRID_PHRASE_SCORES) {
            add(a.beats.map(beat => Math.max(
                0,
                Continua.AnalysisPhraseScores.getPhraseScore(
                    a,
                    beat,
                    Continua.AnalysisLocalBeatLengths.beatLengthAt(a, beat),
                    numBeats))));
        }

        for (let place = 0; place < phraseBeats; place++) {

            if (startBeat !== null && mod(startBeat, phraseBeats) === place) {
                scores[place] += START_ON_PHRASE;
            }

            if (startBeat !== null && mod(startBeat - place, 4) === 0) {
                scores[place] += START_ON_DOWNBEAT;
            }

            if (place % 4 === 0) scores[place] += BEATMAP_DOWNBEAT;

            const backbeat = place % 2 ? -backbeatSide : backbeatSide;

            scores[place] += BACKBEAT * Math.max(
                0,
                Math.min(1, (backbeat - MIN_BACKBEAT) / (CLEAR_BACKBEAT - MIN_BACKBEAT)));

            // One return alone may be after the grid has slipped, so only those that agree with
            // another count.
            const numReturns = kickReturns.filter(half =>
                mod(half * 2 - place, returnBeats) === 0).length;
            scores[place] += Continua.AnalysisPhrasePhases.KICK_RETURN_ON_PLACE *
                Math.max(0, numReturns - 1);
        }

        return scores.indexOf(maxOf(scores));
    };

    return { START_TOLERANCE, getStartBeat, choosePhrasePlace };
})();
