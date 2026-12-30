/**
 * InitialBpmDetector: the whole-number BPM that best fits the track.
 */
Continua.AnalysisInitialBpm = (() => {

    "use strict";

    const { getBeatLength, getMax, toInt } = Continua.AnalysisNumbers;
    const { MAX_BPM, MIN_BPM, MIX_BEATS } = Continua.AnalysisConstants;

    // How well twice a tempo must score against it, or how strong the pulses half way between
    // its beats must be against the beats' own, for the tempo to be taken as twice as fast:
    // nearly as strong as each other means they're beats too.
    const DOUBLE_TEMPO_RATIO = 0.85;

    // The share of a tempo's votes that twice it must have, across the track, to be taken instead.
    const DOUBLE_TEMPO_VOTES = 0.3;

    // The fastest the beat is taken to be, unless the file's BPM tag says otherwise: anything
    // faster is twice the real tempo, from a bass line or hi-hats on the off-beats.  (Drum and bass
    // is about 175.)
    const MAX_LIKELY_BPM = 180;

    // The slowest, likewise: anything slower is half the real tempo, from every other beat being
    // stronger.
    const MIN_LIKELY_BPM = 80;

    /**
     * Gets whether the pulses half way between a tempo's beats are as strong as the beats, so that
     * the beat is really twice as fast.  Its low-frequency peaks are taken on 32 beats from the
     * position, and half way between them, each the best of 3 slices, for the rounding.  Added to
     * BeatMap, whose sums of 32 beats score half tempo as well as the true one.
     */
    const isReallyDoubleTempo = (a, pos, beatLength) => {

        const vlfScores = a.fft.vlfScores;

        if (pos + beatLength * 32 >= vlfScores.length) return false;

        let onBeats = 0;
        let betweenBeats = 0;

        for (let i = 0; i < 32; i++) {

            onBeats += getMax(vlfScores, toInt(pos + beatLength * i) - 1, 3);
            betweenBeats += getMax(vlfScores, toInt(pos + beatLength * (i + 0.5)) - 1, 3);
        }

        return onBeats > 0 && betweenBeats >= onBeats * DOUBLE_TEMPO_RATIO;
    };

    /**
     * Gets the whole-number BPM that's best most often across the track.  The file's BPM tag, if
     * it has one, is used as BeatMap used the file set's BPM: only to choose between half, the
     * same and double.
     */
    const determineInitialBpm = (a, desiredBpm) => {

        const bpmCounts = new Float64Array(300);

        for (let pos = 0; pos < a.trackLength; pos += 640) {

            let bestBpm = 0;
            let bestScore = -Number.MAX_VALUE;
            let bestOff = 0;
            const scoreByBpm = new Float64Array(MAX_BPM + 1);

            for (let bpm = MIN_BPM; bpm <= MAX_BPM; bpm++) {

                const beatLength = getBeatLength(bpm);

                if (pos < beatLength * MIX_BEATS || pos + beatLength * MIX_BEATS >= a.trackLength) {
                    continue;
                }

                let score = -Number.MAX_VALUE;

                let scoreOff = 0;

                for (let off = 0; off < beatLength; off++) {

                    const offScore = Continua.AnalysisBeatScores.getBeatScore32(
                        a,
                        pos + off,
                        beatLength);

                    if (offScore > score) {

                        score = offScore;
                        scoreOff = off;
                    }
                }

                scoreByBpm[bpm] = score;

                if (score > bestScore) {

                    bestScore = score;
                    bestBpm = bpm;
                    bestOff = scoreOff;
                }
            }

            // A slow tempo is half the real one if twice it scores nearly as well, or its half
            // beats are as strong as its beats.  (BeatMap took the slowest of near equals.)
            while (bestBpm !== 0 && bestBpm * 2 <= MAX_LIKELY_BPM &&
                ((scoreByBpm[bestBpm] > 0 &&
                    scoreByBpm[bestBpm * 2] >= scoreByBpm[bestBpm] * DOUBLE_TEMPO_RATIO) ||
                    isReallyDoubleTempo(a, pos + bestOff, getBeatLength(bestBpm)))) {

                bestBpm *= 2;
            }

            if (bestBpm !== 0) {

                for (let x = 0; x < 20; x++) {

                    const score = Math.exp(-x * x * 0.5);

                    bpmCounts[bestBpm + x] += score;
                    bpmCounts[bestBpm - x] += score;
                }
            }
        }

        let bestScore = 0;
        let bpm = 0;

        for (let b = MIN_BPM; b <= MAX_BPM; b++) {

            if (bpmCounts[b] > bestScore) {

                bestScore = bpmCounts[b];
                bpm = b;
            }
        }

        if (bpm === 0) throw Continua.AnalysisFailure.create("No tempo found");

        // If a good share of the track votes for twice the tempo, that's the real one: it explains
        // the slow votes too, as beats on alternate beats, whereas a track as slow as the winner
        // would hardly ever have half beats as strong as its beats, to vote for twice it.
        while (bpm * 2 <= MAX_LIKELY_BPM) {

            let doubleBpm = 0;
            let doubleVotes = 0;

            for (let b = bpm * 2 - 2; b <= Math.min(bpm * 2 + 2, MAX_LIKELY_BPM); b++) {

                if (bpmCounts[b] > doubleVotes) {

                    doubleVotes = bpmCounts[b];
                    doubleBpm = b;
                }
            }

            if (doubleVotes < bpmCounts[bpm] * DOUBLE_TEMPO_VOTES) break;

            bpm = doubleBpm;
        }

        if (bpm > MAX_LIKELY_BPM) {
            bpm /= 2;
        }
        else if (bpm < MIN_LIKELY_BPM) {
            bpm *= 2;
        }

        if (desiredBpm) {

            if (Math.abs(bpm * 2 - desiredBpm) < Math.abs(bpm - desiredBpm)) {
                bpm *= 2;
            }
            else if (Math.abs(bpm / 2 - desiredBpm) < Math.abs(bpm - desiredBpm)) {
                bpm /= 2;
            }
        }

        a.initialBpm = bpm;
        a.initialBeatLength = getBeatLength(bpm);
    };

    return { determineInitialBpm };
})();
