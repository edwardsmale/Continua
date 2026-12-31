/**
 * The track's grid: its downbeats and phrase starts.
 */
Continua.AnalysisGrid = (() => {

    "use strict";

    const { PHRASE_BEATS } = Continua.AnalysisConstants;
    const { mod } = Continua.AnalysisNumbers;

    // How much evidence there must be of a phrase starting a bar before the grid slips for that bar
    // to be a phrase of its own.
    const SHORT_PHRASE_EVIDENCE = 0.5;

    /**
     * Gets the downbeats from the half bars' phrase grid phases: every fourth beat, but where the
     * grid slips by a half bar, which leaves a bar of 2 beats before the phrase it slips onto.
     */
    const downbeatsFromPhases = (phases) => {

        const downbeats = [];

        phases.forEach((phase, half) => {
            if (mod(half - phase, 2) === 0) downbeats.push(half * 2);
        });

        return downbeats;
    };

    /**
     * Gets the phrase starts from the half bars' phrase grid phases: those that the phase there
     * says start one, but where the grid slips a bar later, not the old grid's last start (which
     * would leave a phrase of one bar), so that the phrase before is a bar longer, unless the
     * evidence there is strong too, as for a bar's break before the next phrase. Shorter phrases of
     * 2 or 3 bars are kept as phrases of their own; and, of those, the ones that start 8-bar
     * phrases: every other one, from whichever of the first two each stretch of the grid's evidence
     * favours.
     */
    const phraseStartsFromPhases = (phases, evidence, phraseBeats) => {

        const starts = [];
        const stretches = [];

        phases.forEach((phase, half) => {

            if (mod(half - phase, phraseBeats / 2) !== 0) return;

            const isSlip = half > 0 && phases[half - 1] !== phase;

            // The old grid's start a bar or less before the slip goes.
            if (isSlip && starts.length && half * 2 - starts[starts.length - 1] <= 4 &&
                evidence[starts[starts.length - 1] / 2] < SHORT_PHRASE_EVIDENCE) {

                starts.pop();
                stretches[stretches.length - 1].pop();
            }

            if (isSlip || !stretches.length) stretches.push([]);

            starts.push(half * 2);
            stretches[stretches.length - 1].push(half);
        });

        const eightBarStarts = [];

        for (const halves of stretches) {

            const sums = [0, 0];

            halves.forEach((half, k) => sums[k % 2] += evidence[half]);

            const parity = sums[1] > sums[0] ? 1 : 0;

            halves.forEach((half, k) => { if (k % 2 === parity) eightBarStarts.push(half * 2); });
        }

        return { phraseStarts: starts, eightBarStarts };
    };

    /**
     * Gets a value indicating whether a beat index (an extended one, perhaps beyond the track)
     * starts a phrase: one of the phrase starts, or, beyond the track, on the phrase grid at its
     * end.
     */
    const isPhraseStart = (a, index) => {

        const count = a.phrasePhases.length;

        if (index % 2 !== 0 || !count) return false;

        const half = index / 2;

        if (half >= 0 && half < count) return a.phrases.phraseStarts.includes(index);

        return mod(half - a.phrasePhases[half < 0 ? 0 : count - 1], a.phraseBeats / 2) === 0;
    };

    /**
     * Puts the downbeats where the music says they are, by adding (or, at the very start of the
     * track, dropping) beats before the first so that it's a downbeat, and finds the phrase grid
     * through the track, and the downbeats by it.
     */
    const chooseGrid = (a, left, right, envelopes) => {

        let sounds = Continua.AnalysisSounds.getBeatSounds(a);
        let beatsOnKicks = Continua.AnalysisBeatsOnKicks.getBeatsOnKicks(a, envelopes);

        a.phraseBeats = Continua.AnalysisPhraseLengths.getPhraseBeats(
            Continua.AnalysisSounds.getBeatSounds({ ...a, beats: beatsOnKicks }));

        let startBeat = Continua.AnalysisPhrasePlace.getStartBeat(a, left, right);
        let place = Continua.AnalysisPhrasePlace.choosePhrasePlace(
            a,
            sounds,
            startBeat,
            Continua.AnalysisKickReturns.getKickReturns(beatsOnKicks, envelopes),
            Continua.AnalysisBackbeats.getBackbeatSide(a.beats, left, right));

        const downbeat = place % 4;

        if (downbeat) {

            // Beats added before the first, at the first bar's beat length, as far as the track
            // goes back, and any beats before the downbeat left over dropped.  One found a little
            // before the start of the track is at its start.
            const beatLength = (a.beats[4] - a.beats[0]) / 4;
            const added = [];

            for (let i = 1; i <= 4 - downbeat &&
                a.beats[0] - beatLength * i >=
                    -beatLength * Continua.AnalysisPhrasePlace.START_TOLERANCE; i++) {

                added.unshift(Math.max(0, a.beats[0] - beatLength * i));
            }

            const isAdding = added.length === 4 - downbeat;

            a.beats = isAdding ? added.concat(a.beats) : a.beats.slice(downbeat);
            const moved = isAdding ? 4 - downbeat : -downbeat;

            place += moved;
            if (startBeat !== null) startBeat += moved;

            a.beatyBits = Continua.AnalysisBeatyBits.beatyBitsFromBeats(a);
            Continua.AnalysisBeatsFilling.generateExtendedBeats(a);

            sounds = Continua.AnalysisSounds.getBeatSounds(a);
            beatsOnKicks = Continua.AnalysisBeatsOnKicks.getBeatsOnKicks(a, envelopes);

            a.warnings.push("Downbeat moved by " + downbeat + " beat" +
                (downbeat === 1 ? "" : "s") + ", by the music");
        }

        const numHalfBars = Math.ceil(a.beats.length / 2);

        // Where the kicks return and what matches are found with the beats on the kicks, as they'll
        // end up.
        const kickReturns = Continua.AnalysisKickReturns.getKickReturns(beatsOnKicks, envelopes)
            .filter(index => index % 2 === 0)
            .map(index => index / 2);
        const soundsOnKicks = Continua.AnalysisSounds.getBeatSounds({ ...a, beats: beatsOnKicks });
        const slipMatches = Continua.AnalysisPhrasePatterns.getSlipMatches(
            soundsOnKicks,
            Math.ceil(numHalfBars / 2),
            a.phraseBeats / 4);

        a.phraseEvidence = Continua.AnalysisPhraseEvidence.getPhraseEvidence(sounds, numHalfBars);

        const mainPhase = mod(place / 2, a.phraseBeats / 2);

        a.phrasePhases = Continua.AnalysisPhraseSlips.placeSlips(
            Continua.AnalysisPhrasePhases.getPhrasePhases(
                a.phraseEvidence,
                mainPhase,
                kickReturns,
                slipMatches,
                a.phraseBeats),
            {
                evidence: a.phraseEvidence,
                mainPhase,
                startHalf: startBeat === null ? null : startBeat / 2,
                kickReturns,
                phraseBeats: a.phraseBeats,
                sounds: soundsOnKicks
            });

        a.phrases = phraseStartsFromPhases(
            a.phrasePhases,
            a.phraseEvidence,
            a.phraseBeats);
        a.downbeats = downbeatsFromPhases(a.phrasePhases);

        const phraseBars = a.phraseBeats / 4;

        if (a.phraseBeats !== PHRASE_BEATS) {
            a.warnings.push("The phrases are " + phraseBars + " bars long");
        }

        const slips = a.phrasePhases.filter((phase, half) => half > 0 &&
            phase !== a.phrasePhases[half - 1]).length;

        if (slips) {
            a.warnings.push("The phrases slip " + slips + " time" + (slips === 1 ? "" : "s") +
                " (a phrase longer or shorter than " + phraseBars + " bars)");
        }
    };

    return { SHORT_PHRASE_EVIDENCE, isPhraseStart, chooseGrid };
})();
