/**
 * Analyses a track: a port of the BeatMap code (BeatMap.Core and the Bo FFT) to JavaScript, from
 * its samples (44.1 kHz, stereo) to its beats, downbeats, phrases and mix points, with a small
 * overview of its waveform to draw.  It runs on a worker (see continua-analysis-worker.js), and
 * doesn't touch the page, so the tests can run it too.
 *
 * Positions inside are in slices of SLICE_LENGTH samples, as in BeatMap; the result gives them in
 * seconds.  The stages are in the folders beside this:
 *
 * - spectrum: Fft (Bo) and FFTDataBuilder, each slice's magnitudes in NUM_FREQS bins (of a
 * 512-point FFT, both channels' added), and from them the slice's total, low (LF) and very low
 * (VLF) magnitude, and the rise in each from just before the slice to just after it (the scores);
 * and the waveform's overview.
 * - beats: InitialBpmDetector, the whole-number BPM that best fits the VLF scores across the track;
 * and BeatDetector, the "beaty bits", the parts of the track with a beat, found 4 beats at a time
 * by tweaking a PosBpm (a start position and beat length) to fit the magnitude scores; then
 * corrected for off-beats, extended back and forward along the VLF peaks, started on a downbeat,
 * gap-filled and rounded to whole bars.
 * - kicks: moves the beats onto the kick drum's attacks (not in BeatMap). But where the tempo isn't
 * steady, as when it's played live, the beats are followed instead (see
 * Continua.AnalysisBeatsFollowing), so that they neither drift from it nor miss one.  And where the
 * beat itself moves by half a beat, they do too (see Continua.AnalysisBeatMoves).
 * - phrases: the downbeats, which are every fourth beat but where a bar is cut to half, and the
 * phrase starts across the whole track (not in BeatMap), which are every 4 bars (or
 * another number throughout: see Continua.AnalysisPhraseLengths) from the beat that
 * the whole track's section changes and phrase scores, and where its sound starts, most favour (see
 * choosePhrasePlace), but where a phrase is longer or shorter (see getPhrasePhases, and
 * Continua.AnalysisPhraseSlips, which goes by how well the parts of the track that are alike then
 * line up), as 8-bar phrases where that's favoured too.
 * - mixing: BpmDetector, the left and right phrases, the mix-in near the start and the mix-out near
 * the end, by the phrase score (how much the spectrum before a position differs from after it);
 * and the other places that it could be mixed in or out (see Continua.AnalysisMixOptions).
 *
 * Where BeatMap threw an exception (such as NotSureAboutOffBeats) this carries on, noting it in the
 * result's warnings.
 */
Continua.Analysis = (() => {

    "use strict";

    const { MIN_BPM, MIX_BEATS, OVERVIEW_RATE, SAMPLE_RATE, SLICE_LENGTH, VERSION } =
        Continua.AnalysisConstants;
    const { getBeatLength, getBpm, getDifferences, getMedian, round, toSeconds } =
        Continua.AnalysisNumbers;

    /**
     * Analyses a track.
     *
     * @param {Float32Array} left - The left channel, at 44.1 kHz.
     * @param {Float32Array|null} right - The right channel, or null for a mono track.
     * @param {object} options - tagBpm, the file's BPM tag if it has one; progress, called with
     *   the fraction done.
     */
    const analyse = (left, right, options) => {

        options = options || {};

        const progress = options.progress || (() => { });
        const duration = left.length / SAMPLE_RATE;
        const highs = new Float32Array(Math.floor(left.length / SLICE_LENGTH));
        const magnitudes = Continua.AnalysisFft.getMagnitudes(left, right, progress, highs);
        const fft = Continua.AnalysisFftData.buildFftData(magnitudes);

        const result = {
            version: VERSION,
            duration: round(duration, 3),
            bpm: null,
            beats: [],
            firstDownbeat: 0,
            phraseStarts: [],
            eightBarStarts: [],
            mixIn: null,
            mixOut: null,
            otherMixIns: [],
            otherMixOuts: [],
            warnings: [],
            failure: null,
            overviewRate: OVERVIEW_RATE,
            overview: Continua.AnalysisOverview.buildOverview(left, right, magnitudes)
        };

        let sliceMagsMax = 0;

        for (let i = 0; i < fft.sliceMags.length; i++) {
            sliceMagsMax = Math.max(sliceMagsMax, fft.sliceMags[i]);
        }

        let vlfMax = 0;

        for (let i = 0; i < fft.vlfScores.length; i++) {
            vlfMax = Math.max(vlfMax, fft.vlfScores[i]);
        }

        const a = {
            fft,
            trackLength: fft.trackLength,
            sliceMagsMax,
            highs,
            beatyBitThreshold: Math.max(vlfMax / 2, 12),
            warnings: result.warnings
        };

        try {

            if (fft.trackLength < getBeatLength(MIN_BPM) * MIX_BEATS * 2) {
                throw Continua.AnalysisFailure.create("Too short");
            }

            Continua.AnalysisInitialBpm.determineInitialBpm(a, options.tagBpm || null);
            progress(0.45);

            Continua.AnalysisBeatPositions.determineBeatPositions(a);

            const envelopes = Continua.AnalysisKickOnsets.getKickEnvelopes(left, right);

            Continua.AnalysisOffBeats.moveOffBeatsOntoKicks(a, envelopes);
            Continua.AnalysisRecounting.recountBeats(a, envelopes);
            Continua.AnalysisBeatsFollowing.followBeats(a, envelopes);
            if (a.isFollowed) Continua.AnalysisOffBeats.moveOffBeatsOntoKicks(a, envelopes);
            Continua.AnalysisBeatMoves.followMove(a, left, right, envelopes);
            Continua.AnalysisGrid.chooseGrid(a, left, right, envelopes);
            if (!a.isMoved) Continua.AnalysisBeatsOnKicks.nudgeBeatsOntoKicks(a, envelopes);
            progress(0.8);

            result.beats = a.beats.map(beat => round(Math.max(0, toSeconds(beat)), 4));
            result.bpm = round(getBpm(getMedian(getDifferences(a.beats))), 4);

            // As a list only if they're not simply every fourth beat (see the page's
            // Continua.Downbeats).
            result.firstDownbeat = a.downbeats[0] % 4;

            if (a.downbeats.some((index, i) => index !== a.downbeats[0] + i * 4)) {
                result.downbeats = a.downbeats;
            }

            result.phraseStarts = a.phrases.phraseStarts;
            result.eightBarStarts = a.phrases.eightBarStarts;

            Continua.AnalysisLeftPhrase.determineLeftPhrase(a);
            Continua.AnalysisRightPhrase.determineRightPhrase(a);
            Continua.AnalysisMixOptions.determineMixOptions(a);

            const toMixPoint = (phrase) => ({
                beatIndex: phrase.startIndex,
                time: round(toSeconds(phrase.startPos), 4),
                beats: phrase.stopIndex - phrase.startIndex,
                bpm: round(getBpm(phrase.beatLength), 4),
                firstHalfMelodyScore: phrase.firstHalfMelodyScore,
                secondHalfMelodyScore: phrase.secondHalfMelodyScore,
                energy: phrase.energy,
                energyAfter: phrase.energyAfter,
                lift: phrase.lift,
                repetition: phrase.repetition
            });

            result.mixIn = toMixPoint(a.leftPhrase);
            result.mixOut = toMixPoint(a.rightPhrase);
            result.otherMixIns = a.otherLeftPhrases.map(toMixPoint);
            result.otherMixOuts = a.otherRightPhrases.map(toMixPoint);

            // The mix-out's BPM is that of its phrase: BeatMap mixes at the phrases' own beat
            // lengths, fitted to their beats to 0.001 of a slice.
            result.bpm = result.mixOut.bpm || result.bpm;
        }
        catch (error) {

            if (!error.isAnalysisFailure) throw error;

            result.failure = error.message;

            if (a.beats && a.beats.length && !result.beats.length) {

                result.beats = a.beats.map(beat => round(Math.max(0, toSeconds(beat)), 4));
                result.bpm = round(getBpm(getMedian(getDifferences(a.beats))), 4);
            }
        }

        progress(1);

        return result;
    };

    return { analyse };
})();
