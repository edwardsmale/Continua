/**
 * Continua's audio analysis: a port of the BeatMap code (BeatMap.Core and the Bo FFT) to
 * JavaScript, from a track's samples (44.1 kHz, stereo) to its beats, downbeats, phrases and
 * mix points, with a small overview of its waveform to draw.  It runs on a worker
 * (continua-analysis-worker.js), and doesn't touch the page, so the tests can run it too.
 *
 * Positions inside are in slices of SLICE_LENGTH samples, as in BeatMap; the result gives them in
 * seconds.  The stages, named as BeatMap's classes are:
 *
 * - Fft (Bo) and FFTDataBuilder: each slice's magnitudes in NUM_FREQS bins (of a 512-point FFT,
 *   both channels' added), and from them the slice's total, low (LF) and very low (VLF)
 *   magnitude, and the rise in each from just before the slice to just after it (the scores).
 * - InitialBpmDetector: the whole-number BPM that best fits the VLF scores across the track.
 * - BeatDetector: the "beaty bits", the parts of the track with a beat, found 4 beats at a time by
 *   tweaking a PosBpm (a start position and beat length) to fit the magnitude scores; then
 *   corrected for off-beats, extended back and forward along the VLF peaks, started on a
 *   downbeat, gap-filled and rounded to whole bars.
 * - BpmDetector: the left and right phrases, the mix-in near the start and the mix-out near the
 *   end, by the phrase score (how much the spectrum before a position differs from after it).
 *
 * What BeatMap didn't have: the phrase starts across the whole track, which are every 4 bars
 * from the beat that the whole track's section changes and phrase scores, and where its sound starts,
 * most favour (see choosePhrasePlace), but where a phrase is longer or shorter (see getPhrasePhases), as 8-bar
 * phrases where that's favoured too; the downbeats, which are every fourth beat but where a bar is cut to half; and
 * the waveform overview.  Where BeatMap threw an exception (such as NotSureAboutOffBeats)
 * this carries on, noting it in the result's warnings.
 */
(function (root) {

    "use strict";

    // Bumped whenever the analysis changes what it finds, so that stored analyses are redone.
    const VERSION = 15;

    const SAMPLE_RATE = 44100;

    // From BeatMap's Constants.
    const SLICE_LENGTH = 512;
    const VLF_FREQ = 7;
    const LF_FREQ = 32;
    const NUM_FREQS = 64;
    const MIX_BEATS = 64;
    const MIN_BPM = 60;
    const MAX_BPM = 220;

    // The number of columns a second of the waveform overview.
    const OVERVIEW_RATE = 50;

    class AnalysisFailure extends Error { }

    // ---------------------------------------------------------------------------------------
    // Helpers, as BeatMap's extension methods
    // ---------------------------------------------------------------------------------------

    // C#'s (int)(0.5 + num): rounds half up, but truncates towards zero.
    const toInt = (num) => Math.trunc(0.5 + num);

    const getBeatLength = (bpm) => 60 * SAMPLE_RATE / SLICE_LENGTH / bpm;
    const getBpm = (beatLength) => 60 * SAMPLE_RATE / SLICE_LENGTH / beatLength;

    const getMax = (values, start, length) => {

        let max = -Number.MAX_VALUE;
        let stop = start + length;

        start = Math.max(start, 0);
        stop = Math.min(stop, values.length);

        for (let i = Math.trunc(start); i < Math.trunc(stop); i++) max = Math.max(max, values[i]);

        return max;
    };

    const getMaxIndex = (values, start, length) => {

        let max = -Number.MAX_VALUE;
        let maxIndex = 0;
        let stop = start + length;

        start = Math.max(start, 0);
        stop = Math.min(stop, values.length);

        for (let i = Math.trunc(start); i < Math.trunc(stop); i++) {

            if (values[i] > max) {

                max = values[i];
                maxIndex = i;
            }
        }

        return maxIndex;
    };

    const getAverage = (values, start, length) => {

        start = Math.trunc(start);

        let stop = start + Math.trunc(length);
        let sum = 0;

        start = Math.max(start, 0);
        stop = Math.min(stop, values.length);

        for (let i = start; i < stop; i++) sum += values[i];

        return sum / (stop - start);
    };

    const getMedian = (values) => {

        if (values.length === 0) return 0;

        const sorted = Array.from(values).sort((a, b) => a - b);
        const middle = sorted.length >> 1;

        return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
    };

    const getDifferences = (values) => {

        const differences = [];

        for (let i = 1; i < values.length; i++) differences.push(values[i] - values[i - 1]);

        return differences;
    };

    const round = (value, places) => {

        const factor = Math.pow(10, places);

        return Math.round(value * factor) / factor;
    };

    // ---------------------------------------------------------------------------------------
    // BeatLengths: the beat lengths worth trying, only those that move a beat within 256 of the
    // start to a different slice.
    // ---------------------------------------------------------------------------------------

    const BeatLengths = (() => {

        const cache = {};

        const build = (inc, dp) => {

            const result = [];
            const lower = round(getBeatLength(MAX_BPM), dp);
            const upper = round(getBeatLength(MIN_BPM), dp);
            const previous = new Float64Array(256);

            for (let bl = lower; bl < upper; bl = round(bl + inc, dp)) {

                let different = false;

                for (let i = 0; i < 256; i++) {

                    // Math.Round in C# rounds halves to even; the difference doesn't matter here.
                    const beat = Math.round(bl * i);

                    if (beat !== previous[i]) {

                        different = true;
                        previous[i] = beat;
                    }
                }

                if (different) result.push(bl);
            }

            return Float64Array.from(result);
        };

        const get = (accuracy) => {

            if (!cache[accuracy]) {

                cache[accuracy] = accuracy === "Medium" ? build(0.001, 3) : build(0.1, 1);
            }

            return cache[accuracy];
        };

        // The index of the last beat length at or below the given one, as Array.BinarySearch is
        // used in BeatMap.
        const getStartIndex = (lengths, startBeatLength) => {

            let low = 0;
            let high = lengths.length - 1;

            while (low <= high) {

                const middle = (low + high) >> 1;

                if (lengths[middle] === startBeatLength) return middle;

                if (lengths[middle] < startBeatLength) low = middle + 1;
                else high = middle - 1;
            }

            return Math.max(0, low - 1);
        };

        return { get, getStartIndex };
    })();

    // ---------------------------------------------------------------------------------------
    // PosBpm: a run of beats, from a start position, of a beat length
    // ---------------------------------------------------------------------------------------

    class PosBpm {

        constructor(beatLength, startPos, stopPos) {

            this.beatLength = beatLength;
            this.startPos = startPos;
            this.stopPos = stopPos === undefined ? startPos + beatLength * MIX_BEATS : stopPos;
        }

        get bpm() { return getBpm(this.beatLength); }

        get lengthInBeats() { return toInt((this.stopPos - this.startPos) / this.beatLength); }

        get midPos() { return this.startPos * 0.5 + this.stopPos * 0.5; }

        getBeat(index) { return this.startPos + index * this.beatLength; }

        plus(offset) { return new PosBpm(this.beatLength, this.startPos + offset); }
    }

    // ---------------------------------------------------------------------------------------
    // The FFT (Bo's Fft.cpp): a 512-point FFT of each channel of each slice, unwindowed, the
    // magnitudes of bins 1 to 63 of the two channels added.
    // ---------------------------------------------------------------------------------------

    const createFft = (size) => {

        const levels = Math.log2(size);
        const reverse = new Uint32Array(size);

        for (let i = 0; i < size; i++) {

            let r = 0;

            for (let b = 0; b < levels; b++) r |= ((i >> b) & 1) << (levels - 1 - b);

            reverse[i] = r;
        }

        const cos = new Float64Array(size / 2);
        const sin = new Float64Array(size / 2);

        for (let i = 0; i < size / 2; i++) {

            cos[i] = Math.cos(2 * Math.PI * i / size);
            sin[i] = Math.sin(2 * Math.PI * i / size);
        }

        const re = new Float64Array(size);
        const im = new Float64Array(size);

        // Adds the magnitudes of the first `count` bins of the input to the output.
        const addMagnitudes = (input, offset, output, outputOffset, count) => {

            for (let i = 0; i < size; i++) {

                re[reverse[i]] = input[offset + i] || 0;
                im[reverse[i]] = 0;
            }

            for (let length = 2; length <= size; length <<= 1) {

                const half = length >> 1;
                const step = size / length;

                for (let start = 0; start < size; start += length) {

                    for (let k = 0; k < half; k++) {

                        const c = cos[k * step];
                        const s = -sin[k * step];
                        const a = start + k;
                        const b = a + half;
                        const tr = re[b] * c - im[b] * s;
                        const ti = re[b] * s + im[b] * c;

                        re[b] = re[a] - tr;
                        im[b] = im[a] - ti;
                        re[a] += tr;
                        im[a] += ti;
                    }
                }
            }

            for (let i = 1; i < count; i++) {

                output[outputOffset + i] += Math.sqrt(re[i] * re[i] + im[i] * im[i]);
            }

            // The rest, above the frequencies BeatMap uses, summed (not in BeatMap).
            let rest = 0;

            for (let i = count; i < size / 2; i++) rest += Math.sqrt(re[i] * re[i] + im[i] * im[i]);

            return rest;
        };

        return { addMagnitudes };
    };

    /**
     * Gets each slice's magnitudes (slice-major, NUM_FREQS to a slice, the first always 0),
     * scaled as Bo does, so that the largest is 6,000,000.
     * Each slice's magnitudes above those go in highs, summed (and unscaled).
     */
    const getMagnitudes = (left, right, progress, highs) => {

        const numSlices = Math.floor(left.length / SLICE_LENGTH);
        const magnitudes = new Float32Array(numSlices * NUM_FREQS);
        const fft = createFft(SLICE_LENGTH);

        // The samples as 16-bit values, as Bo reads them.
        const scaled = new Float64Array(SLICE_LENGTH);

        for (let s = 0; s < numSlices; s++) {

            for (const channel of right ? [left, right] : [left, left]) {

                for (let i = 0; i < SLICE_LENGTH; i++) scaled[i] = channel[s * SLICE_LENGTH + i] * 32767;

                highs[s] += fft.addMagnitudes(scaled, 0, magnitudes, s * NUM_FREQS, NUM_FREQS);
            }

            if (progress && s % 5000 === 0) progress(0.3 * s / numSlices);
        }

        let max = 0;

        for (let i = 0; i < magnitudes.length; i++) if (magnitudes[i] > max) max = magnitudes[i];

        const adjust = max > 0 ? 6000000 / max : 1;

        for (let i = 0; i < magnitudes.length; i++) magnitudes[i] *= adjust;

        return magnitudes;
    };

    /**
     * FFTDataBuilder: the slices' totals and scores.
     */
    const buildFftData = (magnitudes) => {

        const numSlices = Math.floor(magnitudes.length / NUM_FREQS);

        const fft = {
            trackLength: numSlices,
            magnitudes,
            sliceMags: new Float32Array(numSlices),
            sliceLFs: new Float32Array(numSlices),
            sliceVLFs: new Float32Array(numSlices),
            magScores: new Float32Array(numSlices),
            lfScores: new Float32Array(numSlices),
            vlfScores: new Float32Array(numSlices)
        };

        let magIndex = 0;

        for (let i = 0; i < numSlices; i++) {

            let vlfTotal = 0;

            for (let f = 1; f < VLF_FREQ; f++) vlfTotal += magnitudes[magIndex + f];

            let lfTotal = vlfTotal;

            for (let f = VLF_FREQ; f < LF_FREQ; f++) lfTotal += magnitudes[magIndex + f];

            let total = lfTotal;

            for (let f = LF_FREQ; f < NUM_FREQS; f++) total += magnitudes[magIndex + f];

            fft.sliceMags[i] = total;
            fft.sliceLFs[i] = lfTotal / 33554432;
            fft.sliceVLFs[i] = vlfTotal / 1248576;

            magIndex += NUM_FREQS;
        }

        if (numSlices < 4) return fft;

        // The rise from the two slices before to the slice and the one after.
        const scoreRises = (values, scores, factor, postFactor) => {

            let max = 0;

            scores[1] = Math.max(values[1], values[2]) * postFactor - values[0];

            for (let i = 2; i < numSlices - 1; i++) {

                const pre = Math.max(values[i - 2], values[i - 1]);
                const post = Math.max(values[i], values[i + 1]);

                scores[i] = factor * (post * postFactor - pre);
                max = Math.max(max, post - pre);
            }

            scores[0] = Math.max(scores[1], scores[2]);
            scores[numSlices - 1] = values[numSlices - 1] * postFactor - Math.max(values[numSlices - 3], values[numSlices - 2]);

            return max;
        };

        const magScoresMax = scoreRises(fft.sliceMags, fft.magScores, 1, 1);
        const lfScoresMax = scoreRises(fft.sliceLFs, fft.lfScores, 1, 1);

        let sliceMagsTotal = 0;

        for (let i = 0; i < numSlices; i++) sliceMagsTotal += fft.sliceMags[i];

        const vlfFactor = sliceMagsTotal > 0 ? 46000000 / (sliceMagsTotal / numSlices) : 0;

        scoreRises(fft.sliceVLFs, fft.vlfScores, vlfFactor, 1.1);

        const lfFactor = lfScoresMax > 0 ? 0.5 / lfScoresMax : 0;
        const magScoresFactor = magScoresMax > 0 ? 0.5 / magScoresMax : 0;

        for (let i = 0; i < numSlices; i++) {

            fft.lfScores[i] *= lfFactor;
            fft.magScores[i] *= magScoresFactor;
        }

        return fft;
    };

    // ---------------------------------------------------------------------------------------
    // Scoring
    // ---------------------------------------------------------------------------------------

    /**
     * BeatScoreCalculator.GetScore32: 32 beats' worth of VLF scores.
     */
    const getBeatScore32 = (a, pos, beatLength) => {

        if (pos + beatLength * 32 >= a.fft.vlfScores.length) return 0;

        let sum = 0;

        for (let i = 0; i < 32; i++) sum += a.fft.vlfScores[toInt(pos + beatLength * i)];

        return sum;
    };

    /**
     * BeatScoreCalculator.GetScore: the VLF peaks on the PosBpm's beats.
     */
    const getBeatScore = (a, posBpm, numBeats) => {

        let sum = 0;

        for (let i = 0; i < numBeats; i++) {

            const pos = toInt(posBpm.startPos + posBpm.beatLength * i);

            sum += getMax(a.fft.vlfScores, pos - 1, 3);
        }

        return sum * a.sliceMagsMax * 0.00000003333;
    };

    /**
     * HasBeatScoreCalculator.GetScore: how much the beat score varies as the PosBpm is moved
     * through a quarter of a beat, which is a lot where there's a beat.  (BeatMap repeats this for
     * each low-accuracy beat length within a slice of the PosBpm's, but as the beat length isn't
     * used, the repetitions don't change it.)
     */
    const getHasBeatScore = (a, posBpm, numBeats) => {

        let num = 0;
        let sum = 0;
        let sumOfSquares = 0;

        for (let offset = 0; offset < Math.trunc(posBpm.beatLength * 0.25); offset++) {

            const score = getBeatScore(a, posBpm.plus(offset), numBeats);

            sum += score;
            sumOfSquares += score * score;
            num++;
        }

        return num === 0 ? 0 : (sumOfSquares - sum * sum / num) / num;
    };

    /**
     * PhraseScoreCalculator.GetPhraseScore: how much the position is the start of a phrase, as
     * how much more the numBeats before it differ from it than the numBeats after it do.
     */
    const getPhraseScore = (a, pos, beatLength, numBeats) => {

        const start = toInt(pos - beatLength * numBeats);
        const middle = toInt(pos);
        const numSlices = middle - start;
        const stop = middle + numSlices;
        const magnitudes = a.fft.magnitudes;

        if (middle + numSlices >= a.fft.trackLength) return 0;

        const qa = start * NUM_FREQS;
        const qb = middle * NUM_FREQS;
        const qc = stop * NUM_FREQS;

        let sum = 0;
        let num = 0;

        for (let i = 0; i < numSlices * NUM_FREQS; i++) {

            if (qa + i >= 0 && qc + i < magnitudes.length) {

                const mab = magnitudes[qa + i] - magnitudes[qb + i];
                const mcb = magnitudes[qc + i] - magnitudes[qb + i];

                sum += 0.0000000001 * (mab * mab - mcb * mcb);
                num++;
            }
        }

        return num ? sum / num : 0;
    };

    /**
     * DownBeatPhraseScoreCalculator.GetDownPhraseScore: as the phrase score, unscaled.
     */
    const getDownPhraseScore = (a, pos, beatLength, numBeats) => {

        const start = toInt(pos - beatLength * numBeats);
        const middle = toInt(pos);
        const numSlices = middle - start;
        const stop = middle + numSlices;
        const magnitudes = a.fft.magnitudes;

        if (start < 0 || stop + numSlices >= a.fft.trackLength) return 0;

        const qa = start * NUM_FREQS;
        const qb = middle * NUM_FREQS;
        const qc = stop * NUM_FREQS;
        const num = numSlices * NUM_FREQS;

        let sum = 0;

        for (let i = 1; i < num; i++) {

            const mab = magnitudes[qa + i] - magnitudes[qb + i];
            const mcb = magnitudes[qc + i] - magnitudes[qb + i];

            sum += mab * mab - mcb * mcb;
        }

        return sum / numBeats;
    };

    /**
     * HasMelodyScoreCalculator.GetScore: how much the spectrum between the positions is peaked,
     * as melody makes it.
     */
    const getMelodyScore = (a, startPos, stopPos) => {

        const freqs = new Float64Array(NUM_FREQS);
        const magnitudes = a.fft.magnitudes;

        for (let pos = Math.trunc(startPos); pos < Math.trunc(stopPos); pos++) {

            if ((pos + 1) * NUM_FREQS >= magnitudes.length) break;

            if (pos < 0) continue;

            for (let f = 8; f < NUM_FREQS; f++) freqs[f] += magnitudes[pos * NUM_FREQS + f] / 1000000;
        }

        let sum = 0;
        let sumOfSquares = 0;

        for (let i = 0; i < NUM_FREQS; i++) {

            sum += freqs[i];
            sumOfSquares += freqs[i] * freqs[i];
        }

        const variance = (sumOfSquares - sum * sum / NUM_FREQS) / NUM_FREQS;

        return 0.0001 * variance / (stopPos - startPos);
    };

    // ---------------------------------------------------------------------------------------
    // PosBpmTweaker
    // ---------------------------------------------------------------------------------------

    const getTweakScore = (a, numBeats, beatLength, pos) => {

        let sum = 0;
        let num = 0;
        const scores = a.fft.magScores;

        for (let i = 0; i < numBeats; i++) {

            const index = toInt(pos + beatLength * i);

            if (index < 0) continue;

            if (index >= scores.length) break;

            sum += scores[index];
            num++;
        }

        return num <= 0 ? 0 : (sum / num) * 36 / num;
    };

    const getTweakScore2 = (a, numBeats, beatLength, pos) => {

        let sum = 0;
        let num = 0;
        const scores = a.fft.magScores;

        for (let i = 0; i < numBeats; i++) {

            const index = toInt(pos + beatLength * i);

            if (index < 0) continue;

            if (index >= scores.length) break;

            sum += getMax(scores, index - 1, 3);
            num++;
        }

        return num === 0 ? 0 : sum / num;
    };

    /**
     * Finds the start position (within posRange of the PosBpm's) and beat length (within
     * bpmRange BPM of its) that best fit the magnitude scores, or null if there are none to try.
     */
    const tweakPosBpm = (a, posBpm, posRange, bpmRange) => {

        bpmRange = bpmRange === undefined ? 4 : bpmRange;

        const leftPos = posBpm.startPos - posRange;
        const rightPos = posBpm.startPos + posRange;
        const numBeats = posBpm.lengthInBeats;
        const lengths = BeatLengths.get("Medium");

        const startBeatLength = getBeatLength(posBpm.bpm + bpmRange);
        const stopBeatLength = getBeatLength(posBpm.bpm - bpmRange);

        let index = BeatLengths.getStartIndex(lengths, startBeatLength);

        let bestScore = -Number.MAX_VALUE;
        let bestPos = posBpm.startPos;
        let bestBeatLength = posBpm.beatLength;

        while (index < lengths.length) {

            const beatLength = lengths[index++];

            if (beatLength >= stopBeatLength) break;

            const r = Math.min(rightPos, a.fft.lfScores.length - beatLength * 8);

            for (let pos = leftPos; pos <= r; pos++) {

                const score = getTweakScore(a, numBeats, beatLength, pos);

                if (score > bestScore) {

                    bestScore = score;
                    bestPos = pos;
                    bestBeatLength = beatLength;
                }
            }
        }

        if (bestScore === -Number.MAX_VALUE) return null;

        return new PosBpm(bestBeatLength, bestPos, bestPos + bestBeatLength * numBeats);
    };

    // ---------------------------------------------------------------------------------------
    // InitialBpmDetector
    // ---------------------------------------------------------------------------------------

    // How well twice a tempo must score against it, or how strong the pulses half way between
    // its beats must be against the beats' own, for the tempo to be taken as twice as fast:
    // nearly as strong as each other means they're beats too.
    const DOUBLE_TEMPO_RATIO = 0.85;

    // The share of a tempo's votes that twice it must have, across the track, to be taken instead.
    const DOUBLE_TEMPO_VOTES = 0.3;

    // The fastest the beat is taken to be, unless the file's BPM tag says otherwise: anything faster is
    // twice the real tempo, from a bass line or hi-hats on the off-beats.  (Drum and bass is about 175.)
    const MAX_LIKELY_BPM = 180;

    // The slowest, likewise: anything slower is half the real tempo, from every other beat being stronger.
    const MIN_LIKELY_BPM = 80;

    /**
     * Gets whether the pulses half way between a tempo's beats are as strong as the beats, so
     * that the beat is really twice as fast.  Its low-frequency peaks are taken on 32 beats from
     * the position, and half way between them, each the best of 3 slices, for the rounding.
     * Added to BeatMap, whose sums of 32 beats score half tempo as well as the true one.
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

                if (pos < beatLength * MIX_BEATS || pos + beatLength * MIX_BEATS >= a.trackLength) continue;

                let score = -Number.MAX_VALUE;

                let scoreOff = 0;

                for (let off = 0; off < beatLength; off++) {

                    const offScore = getBeatScore32(a, pos + off, beatLength);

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
                ((scoreByBpm[bestBpm] > 0 && scoreByBpm[bestBpm * 2] >= scoreByBpm[bestBpm] * DOUBLE_TEMPO_RATIO) ||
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

        if (bpm === 0) throw new AnalysisFailure("No tempo found");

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

        if (bpm > MAX_LIKELY_BPM) bpm /= 2;
        else if (bpm < MIN_LIKELY_BPM) bpm *= 2;

        if (desiredBpm) {

            if (Math.abs(bpm * 2 - desiredBpm) < Math.abs(bpm - desiredBpm)) bpm *= 2;
            else if (Math.abs(bpm / 2 - desiredBpm) < Math.abs(bpm - desiredBpm)) bpm /= 2;
        }

        a.initialBpm = bpm;
        a.initialBeatLength = getBeatLength(bpm);
    };

    // ---------------------------------------------------------------------------------------
    // StartOfBeatyBitDetector
    // ---------------------------------------------------------------------------------------

    const getStartOfNextBeatyBit = (a, startPos) => {

        const vlfScores = a.fft.vlfScores;

        for (let pos = startPos; pos < a.trackLength; pos++) {

            if (vlfScores[pos] >= a.beatyBitThreshold) {

                const beatLength = a.initialBeatLength;
                const posBpm = tweakPosBpm(a, new PosBpm(beatLength, pos, pos + beatLength * 128), beatLength * 0.25);

                if (posBpm !== null) return toInt(posBpm.startPos);
            }
        }

        return null;
    };

    // ---------------------------------------------------------------------------------------
    // BeatDetector
    // ---------------------------------------------------------------------------------------

    // A beaty bit: a run of beats, with the lengths between them.
    const createBeatyBit = (beats) => {

        const bit = { beats: Array.from(beats), beatLengths: [] };

        updateBeatLengths(bit);

        return bit;
    };

    const updateBeatLengths = (bit) => {

        bit.beatLengths = [];

        for (let i = 0; i < bit.beats.length - 1; i++) bit.beatLengths.push(bit.beats[i + 1] - bit.beats[i]);
    };

    const flatten = (beatyBits) => {

        const beats = [];

        for (const bit of beatyBits) for (const beat of bit.beats) beats.push(beat);

        return beats;
    };

    /**
     * Sets the beat length at each beat: the median gap between the beats within about four
     * beats of it, leaving out any more than 2 slices from the median of them all.  Kept sorted
     * by position, for finding the nearest.
     */
    const determineBeatLengths = (a) => {

        const beats = flatten(a.beatyBits);
        const window = a.initialBeatLength * 4.25;
        const entries = [];

        let from = 0;

        for (let i = 0; i < beats.length; i++) {

            const pos = beats[i];

            while (from < beats.length && beats[from] < pos - window) from++;

            const near = [];

            for (let j = from; j < beats.length && beats[j] < pos + window; j++) near.push(beats[j]);

            entries.push([pos, getMedian(getDifferences(near))]);
        }

        const median = getMedian(entries.map(entry => entry[1]));
        const kept = entries.filter(entry => Math.abs(entry[1] - median) < 2);

        kept.sort((x, y) => x[0] - y[0]);

        a.posBeatLengthPositions = Float64Array.from(kept.map(entry => entry[0]));
        a.posBeatLengthValues = Float64Array.from(kept.map(entry => entry[1]));
        a.minBeatLength = Math.min(...a.posBeatLengthValues);
        a.maxBeatLength = Math.max(...a.posBeatLengthValues);
        a.roughBeatLength = getMedian(a.posBeatLengthValues);

        if (kept.length === 0) throw new AnalysisFailure("No steady beat found");
    };

    // The beat length at the beat nearest the position.
    const beatLengthAt = (a, pos) => {

        const positions = a.posBeatLengthPositions;
        let low = 0;
        let high = positions.length - 1;

        while (low < high) {

            const middle = (low + high) >> 1;

            if (positions[middle] < pos) low = middle + 1;
            else high = middle;
        }

        if (low > 0 && Math.abs(positions[low - 1] - pos) <= Math.abs(positions[low] - pos)) low--;

        return a.posBeatLengthValues[low];
    };

    const calculateBeatyBits = (a) => {

        const OVERLAP_START = 4;
        const OVERLAP_STOP = 32;
        const BEATS_PER = 4;

        const beatyBits = [];
        const first = getStartOfNextBeatyBit(a, 0);

        if (first === null) throw new AnalysisFailure("No beat found");

        let beatLength = a.initialBeatLength;
        let posBpm = tweakPosBpm(a, new PosBpm(beatLength, first, first + beatLength * 128), beatLength * 0.25);

        if (posBpm === null) throw new AnalysisFailure("No beat found");

        let pos = posBpm.startPos;

        beatLength = posBpm.beatLength;

        let numNoBeat = 0;
        let beats = [];

        while (pos < a.trackLength) {

            if (pos + beatLength * 8 >= a.trackLength) break;

            if (numNoBeat >= 4) {

                if (beats.length) beatyBits.push(createBeatyBit(beats));

                beats = [];

                const next = getStartOfNextBeatyBit(a, Math.trunc(pos));

                if (next === null) break;

                pos = next;
                numNoBeat = 0;
                continue;
            }

            let overlapStart = OVERLAP_START;
            let overlapStop = OVERLAP_STOP;
            let shiftAmount = 0;

            posBpm = new PosBpm(beatLength, pos - beatLength * overlapStart, pos + beatLength * overlapStop);

            while (posBpm.startPos < 0) {

                overlapStart--;
                overlapStop++;
                shiftAmount++;

                posBpm = new PosBpm(beatLength, pos - beatLength * overlapStart, pos + beatLength * overlapStop);
            }

            while (posBpm.stopPos >= a.trackLength) {

                overlapStart++;
                overlapStop--;
                shiftAmount--;

                posBpm = new PosBpm(beatLength, pos - beatLength * overlapStart, pos + beatLength * overlapStop);
            }

            const tweaked = tweakPosBpm(a, posBpm, beatLength * 0.1);

            let isUncertainTweak = tweaked === null;

            if (!isUncertainTweak) {

                const startPos = tweaked.startPos - shiftAmount * tweaked.beatLength;
                const score = getTweakScore(a, tweaked.lengthInBeats, tweaked.beatLength, startPos);

                if (score < 0.049) isUncertainTweak = true;
            }

            if (isUncertainTweak) {

                pos += beatLength;
                numNoBeat++;
            }
            else {

                posBpm = tweaked;
                beatLength = posBpm.beatLength;
                pos = posBpm.getBeat(overlapStart);

                for (let i = -numNoBeat; i < BEATS_PER; i++) beats.push(pos + i * beatLength);

                pos += BEATS_PER * beatLength;
                numNoBeat = 0;
            }
        }

        if (beats.length >= 16) beatyBits.push(createBeatyBit(beats));

        if (beatyBits.length === 0) throw new AnalysisFailure("No beat found");

        return beatyBits;
    };

    /**
     * Moves the beaty bits that are on the off-beat by half a beat: those whose low-frequency
     * scores are higher half way between their beats than on them.
     */
    const correctOffBeatBeatyBits = (a) => {

        for (const bit of a.beatyBits) {

            let onBeatScore = 0;
            let offBeatScore = 0;

            for (let j = 0; j < bit.beats.length - 1; j++) {

                onBeatScore += getMax(a.fft.lfScores, bit.beats[j] - 1, 3);
                offBeatScore += getMax(a.fft.lfScores, bit.beats[j] + bit.beatLengths[j] * 0.5 - 3, 7);
            }

            if (Math.abs(offBeatScore - onBeatScore) < onBeatScore * 0.005) {

                a.warnings.push("Not sure about the off-beats at " + toSeconds(bit.beats[0]).toFixed(1) + " s");
                continue;
            }

            if (offBeatScore > onBeatScore * 1.06) {

                const last = bit.beats.length - 1;

                for (let j = 0; j < last; j++) bit.beats[j] += bit.beatLengths[j] * 0.5;

                bit.beats[last] += bit.beatLengths[last - 1] * 0.5;
                updateBeatLengths(bit);
            }
        }
    };

    /**
     * Extends each beaty bit back along the VLF peaks, to the end of the one before, and then
     * starts it on its downbeat: the beat (taken four at a time) with the highest phrase score
     * and VLF peak, unless the first bit starts at the very start of the track with a strong beat.
     */
    const extendBeatyBitsStart = (a) => {

        let endOfLastBeatyBit = 0;

        for (let i = 0; i < a.beatyBits.length; i++) {

            const bit = a.beatyBits[i];

            let pos = bit.beats[0];
            let posMin = bit.beats[0];
            let posMax = bit.beats[0];
            let beatLength = beatLengthAt(a, bit.beats[0]);

            const stop = i === 0 ? 0 : endOfLastBeatyBit + beatLength * 0.5;

            while (true) {

                beatLength = beatLengthAt(a, pos);
                pos -= beatLength;

                if (pos <= stop) break;

                posMin -= a.minBeatLength;
                posMax -= a.maxBeatLength;

                const threshold = Math.abs(posMin - posMax) < beatLength * 0.25 ? 6 : 14;

                if (getMax(a.fft.vlfScores, pos - 2, 4) < threshold) continue;

                const newPos = getMaxIndex(a.fft.vlfScores, pos - 2, 4);

                if (newPos !== toInt(pos)) pos = newPos;

                let q = bit.beats[0];
                const beatsApart = toInt((q - pos) / beatLength);

                if (beatsApart <= 0) continue;

                beatLength = (q - pos) / beatsApart;

                while (true) {

                    q -= beatLength;

                    if (q < pos + beatLength * 0.5) break;

                    bit.beats.unshift(q);
                }

                bit.beats.unshift(pos);
            }

            updateBeatLengths(bit);

            const length = a.initialBeatLength;
            let assumeFirstBeatIsDownBeat = false;

            if (i === 0 && bit.beats[0] < length * 4 && bit.beatLengths.length) {

                const hasBeatScore = getHasBeatScore(a, new PosBpm(bit.beatLengths[0], bit.beats[0]), 32);

                if (hasBeatScore >= 14000) assumeFirstBeatIsDownBeat = true;
            }

            if (!assumeFirstBeatIsDownBeat) {

                let bestScore = 0;
                let bestBeatIndex = 0;

                for (let j = 0; j < bit.beats.length - 4; j++) {

                    const phraseScore = getDownPhraseScore(a, bit.beats[j], bit.beatLengths[j], 1);
                    const vlf = getMax(a.fft.vlfScores, bit.beats[j] - 5, 11);
                    const score = phraseScore * vlf;

                    if (score > bestScore) {

                        bestScore = score;
                        bestBeatIndex = j;
                    }
                }

                bestBeatIndex %= 4;

                if (bestBeatIndex !== 0) bit.beats.splice(0, bestBeatIndex);
            }

            updateBeatLengths(bit);

            endOfLastBeatyBit = bit.beats[bit.beats.length - 1];
        }
    };

    /**
     * Extends each beaty bit forward along the VLF peaks, to the start of the one after, and the
     * last to the end of the track if it's within 8 beats of it.
     */
    const extendBeatyBitsEnd = (a) => {

        let startOfNextBeatyBit = a.trackLength;

        for (let i = a.beatyBits.length - 1; i >= 0; i--) {

            const bit = a.beatyBits[i];
            const lastOf = () => bit.beats[bit.beats.length - 1];

            let pos = lastOf();
            let posMin = pos;
            let posMax = pos;
            let beatLength = beatLengthAt(a, pos);

            const stop = i === a.beatyBits.length - 1 ? a.trackLength : startOfNextBeatyBit - beatLength * 0.5;

            while (true) {

                beatLength = beatLengthAt(a, pos);
                pos += beatLength;

                if (pos >= stop) break;

                posMin += a.minBeatLength;
                posMax += a.maxBeatLength;

                const threshold = Math.abs(posMin - posMax) < beatLength * 0.25 ? 6 : 14;

                if (getMax(a.fft.vlfScores, pos - 2, 4) < threshold) break;

                const newPos = getMaxIndex(a.fft.vlfScores, pos - 2, 4);

                if (newPos !== toInt(pos)) pos = newPos;

                let q = lastOf();
                const beatsApart = toInt((pos - q) / beatLength);

                if (beatsApart <= 0) break;

                beatLength = (pos - q) / beatsApart;

                // BeatMap adds the found beat before those between; they're sorted here instead,
                // so that the beats stay in order.
                const between = [];

                while (true) {

                    q += beatLength;

                    if (q >= pos - beatLength * 0.5) break;

                    between.push(q);
                }

                bit.beats.push(...between, pos);
            }

            updateBeatLengths(bit);

            startOfNextBeatyBit = bit.beats[0];
        }

        const finalBit = a.beatyBits[a.beatyBits.length - 1];
        let finalBeatPos = finalBit.beats[finalBit.beats.length - 1];
        const finalBeatLength = beatLengthAt(a, finalBeatPos);

        if (a.trackLength - finalBeatPos <= finalBeatLength * 8) {

            while (true) {

                finalBeatPos += finalBeatLength;

                if (finalBeatPos >= a.trackLength) break;

                finalBit.beats.push(finalBeatPos);
            }

            updateBeatLengths(finalBit);
        }
    };

    const addBeats = (list, start, stop, beatLength) => {

        for (let pos = start; pos + beatLength * 0.5 < stop; pos += beatLength) list.push(pos);
    };

    /**
     * GapFiller.FillGapsBetweenBeats: fills the gaps between beats with beats, evenly, or, for a
     * gap of 16 beats or more, with the number of beats that best fits the magnitude scores, if
     * any fits well.
     */
    const fillGapsBetweenBeats = (a) => {

        const beats = a.beats;
        const filled = [beats[0], beats[1]];

        for (let i = 2; i < beats.length; i++) {

            const next = beats[i];
            const prev = beats[i - 1];

            let beatsApart = toInt((next - prev) / a.initialBeatLength);

            if (beatsApart > 1) {

                beatsApart = toInt((next - prev) / beatLengthAt(a, prev));

                if (beatsApart < 16) {

                    const beatLength = (next - prev) / beatsApart;

                    addBeats(filled, prev + beatLength, next, beatLength);
                }
                else {

                    let zeroScore = 0;
                    let zeroBeatLength = 0;
                    let bestBeatLength = a.initialBeatLength;
                    let bestScore = -Number.MAX_VALUE;

                    const d = Math.trunc(beatsApart / 16);

                    for (let numBeats = beatsApart - d; numBeats <= beatsApart + d; numBeats++) {

                        if (numBeats < 1) continue;

                        const beatLength = (next - prev) / numBeats;
                        const score = getTweakScore2(a, numBeats, beatLength, prev + beatLength);

                        if (score > bestScore) {

                            bestScore = score;
                            bestBeatLength = beatLength;
                        }

                        if (numBeats === beatsApart) {

                            zeroScore = score;
                            zeroBeatLength = beatLength;
                        }
                    }

                    if (bestScore >= 0.2) {

                        if (zeroScore * 1.5 >= bestScore) bestBeatLength = zeroBeatLength;

                        addBeats(filled, prev + bestBeatLength, next, bestBeatLength);
                    }
                }
            }

            filled.push(next);
        }

        return filled;
    };

    /**
     * GapFiller.FillWholeBarsBetweenBeats: fills each gap left between the (now whole-bar) beaty
     * bits with whole bars of beats.
     */
    const fillWholeBarsBetweenBeats = (a) => {

        const beats = a.beats;
        const filled = [beats[0], beats[1]];

        for (let i = 2; i < beats.length; i++) {

            const next = beats[i];
            const prev = beats[i - 1];

            if (toInt((next - prev) / a.initialBeatLength) > 1) {

                const bl = 0.5 * (beatLengthAt(a, next) + beatLengthAt(a, prev));
                const beatsApart = toInt((next - prev) / bl / 4) * 4 + 1;
                const beatLength = (next - prev) / beatsApart;

                addBeats(filled, prev + beatLength, next, beatLength);
            }

            filled.push(next);
        }

        return filled;
    };

    // Splits the beats into beaty bits wherever there's a gap of more than 1.5 beats.
    const beatyBitsFromBeats = (a) => {

        const bits = [];
        let current = null;

        for (let i = 0; i < a.beats.length; i++) {

            if (i === 0 || a.beats[i] - a.beats[i - 1] >= a.roughBeatLength * 1.5) {

                if (current) bits.push(createBeatyBit(current));

                current = [];
            }

            current.push(a.beats[i]);
        }

        if (current && current.length) bits.push(createBeatyBit(current));

        return bits;
    };

    // Ends each beaty bit but the last on a whole bar.
    const roundBeatyBitsToWholeBars = (a) => {

        for (let i = 0; i < a.beatyBits.length - 1; i++) {

            const bit = a.beatyBits[i];
            const remove = bit.beats.length % 4;

            if (remove) bit.beats.splice(bit.beats.length - remove, remove);

            updateBeatLengths(bit);
        }

        a.beatyBits = a.beatyBits.filter(bit => bit.beats.length > 0);
    };

    /**
     * The beats by index, including up to 16 (a whole number of bars) before the first and 16
     * after the last, at the first and last 32 beats' average length, within the track.
     *
     * (BeatMap's loop for those after the last ran only while the index was at most 16, so added
     * none to any track of more than 16 beats; this adds them, as DetermineRightPhrase expects.)
     */
    const generateExtendedBeats = (a) => {

        const beats = a.beats;
        const extended = new Map();

        if (beats.length < 33) throw new AnalysisFailure("Not enough beats");

        let bl = (beats[32] - beats[0]) / 32;
        let ps = beats[0];
        let before = [];

        for (let ix = -1; ix >= -16; ix--) {

            ps -= bl;

            if (ps < 0) break;

            before.push([ix, ps]);
        }

        // A whole number of bars before.
        before = before.slice(0, before.length - before.length % 4);

        for (const [ix, value] of before.reverse()) extended.set(ix, value);

        beats.forEach((beat, index) => extended.set(index, beat));

        bl = (beats[beats.length - 1] - beats[beats.length - 33]) / 32;
        ps = beats[beats.length - 1];

        for (let ix = beats.length; ix <= beats.length - 1 + 16; ix++) {

            ps += bl;

            if (ps >= a.trackLength) break;

            extended.set(ix, ps);
        }

        a.extendedBeats = extended;
        a.extendedFirst = before.length ? -before.length : 0;
        a.extendedLast = Math.max(...extended.keys());
    };

    const determineBeatPositions = (a) => {

        a.beatyBits = calculateBeatyBits(a);
        determineBeatLengths(a);

        correctOffBeatBeatyBits(a);
        a.beats = flatten(a.beatyBits);
        determineBeatLengths(a);

        extendBeatyBitsStart(a);
        a.beats = flatten(a.beatyBits);

        extendBeatyBitsEnd(a);
        a.beats = flatten(a.beatyBits);

        a.beats = fillGapsBetweenBeats(a);
        a.beatyBits = beatyBitsFromBeats(a);

        roundBeatyBitsToWholeBars(a);
        a.beats = flatten(a.beatyBits);

        a.beats = fillWholeBarsBetweenBeats(a);
        a.beatyBits = beatyBitsFromBeats(a);

        if (a.beats.length < 64) throw new AnalysisFailure("Not enough beats (" + a.beats.length + ")");

        generateExtendedBeats(a);
    };

    // ---------------------------------------------------------------------------------------
    // BpmDetector: the left and right phrases
    // ---------------------------------------------------------------------------------------

    // The phrase score, plus 1, at the extended beat, or 0 if there's none.
    const getPh = (a, beatIndex, numBeats) => {

        if (!a.extendedBeats.has(beatIndex)) return 0;

        const pos = a.extendedBeats.get(beatIndex);

        return getPhraseScore(a, pos, beatLengthAt(a, pos), numBeats) + 1;
    };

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

    // The extended beats' indexes that start bars: the downbeats, and every fourth beat before and after them.
    const barIndexes = (a) => {

        const indexes = [...a.downbeats];

        for (let ix = indexes[0] - 4; ix >= a.extendedFirst; ix -= 4) indexes.unshift(ix);
        for (let ix = indexes[indexes.length - 1] + 4; ix <= a.extendedLast; ix += 4) indexes.push(ix);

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
     * still fit one tempo about as well as the phrase's own do, the phrase's and those after it, and
     * then before it, as far as there are beats (not in BeatMap, whose phrases were longer).
     */
    const getFitBeats = (a, startIndex, numBeats) => {

        const window = (count) => {

            let start = startIndex;
            let beats = numBeats;

            while (beats < count && a.extendedBeats.has(start + beats + 1)) beats++;
            while (beats < count && a.extendedBeats.has(start - 1)) { start--; beats++; }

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

            for (let i = 1; i <= beats; i++) sum += (a.extendedBeats.get(start + i) - first - i * beatLength) ** 2;

            return Math.sqrt(sum / beats);
        };

        // Measured against the phrase's own beats, which more beats mustn't fit much worse.
        const phrase = { start: startIndex, beats: numBeats };
        const limit = Math.max(misfit(phrase), 0.5) * FIT_TOLERANCE;

        return FIT_BEATS.filter(count => count > numBeats).map(window).filter(item => misfit(item) <= limit).pop() || phrase;
    };

    const makePhrase = (a, startIndex, stopIndex, numBeats) => {

        const fit = getFitBeats(a, startIndex, numBeats);
        const beatLength = determineBestBeatLength(a, fit.start, fit.beats);
        const phrase = new PosBpm(beatLength, a.extendedBeats.get(startIndex), a.extendedBeats.get(stopIndex));

        return {
            startIndex,
            stopIndex,
            beatLength,
            startPos: phrase.startPos,
            stopPos: phrase.stopPos,
            firstHalfMelodyScore: getMelodyScore(a, phrase.startPos, phrase.midPos),
            secondHalfMelodyScore: getMelodyScore(a, phrase.midPos, phrase.stopPos),
            averageMagnitude: getAverage(a.fft.sliceMags, phrase.startPos, phrase.stopPos - phrase.startPos)
        };
    };

    /**
     * The left phrase, the incoming track's part of a mix: it ends on the bar, between the 64th
     * and 192nd beats, most favoured by the 16-beat phrase score and (a little) nearness to the
     * start, and starts 16 or 8 bars before that, where the 4-beat phrase score is highest.
     *
     * Unlike BeatMap's, it ends on a phrase start (see chooseGrid), and starts on one too.
     */
    const determineLeftPhrase = (a) => {

        const numBeats = a.beats.length;
        let scores = new Map();

        // On a phrase start, or else (if there's no mix-in on one) on any bar.
        for (const onPhrases of [true, false]) {

            scores = getLeftPhraseScores(a, numBeats, onPhrases);

            if (scores.size) break;
        }

        if (scores.size === 0) throw new AnalysisFailure("No mix-in found");

        const phraseBeatIndex = entryWithMaxValue(scores);
        const startIndex = chooseMixStart(a, phraseBeatIndex, SHORTER_MIX_IN_MARGIN, () => true);

        a.leftPhrase = makePhrase(a, startIndex, phraseBeatIndex, phraseBeatIndex - startIndex);
    };

    // The lengths (in beats) a mix phrase is, 16 or 8 bars, the longer first; and how many times better
    // the shorter must score to be taken, for the mix-in, and for the mix-out, which is nearly always
    // the longer.
    const MIX_LENGTHS = [64, 32];
    const SHORTER_MIX_IN_MARGIN = 1.035;
    const SHORTER_MIX_OUT_MARGIN = 1.25;

    // How much the left phrase's end is favoured for being near the start of the track: its score is
    // divided by the beats before it to this power.
    const LEFT_PHRASE_NEARNESS = 0.25;

    /**
     * Gets where a mix phrase ending at a beat index starts: on the phrase start 16 or 8 bars before
     * it where the 4-beat phrase score is highest, the longer unless the shorter's is margin times
     * better; or, if neither is one, on any phrase start 16 to 64 beats before it; or, with none, as BeatMap does, 16, 32,
     * 48 or 64 beats before it, wherever that score is highest.  Only where allowed (a function of
     * the beat index) says it may.
     */
    const chooseMixStart = (a, stopIndex, margin, allowed) => {

        const best = (indexes) => {

            let bestIndex = null;
            let bestScore = 0;

            for (const index of indexes) {

                if (!allowed(index)) continue;

                const score = getPh(a, index, 4);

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

            if (isPhraseStart(a, stopIndex - length)) onPhrases.push(stopIndex - length);

            if (length % 16 === 0) onBars.push(stopIndex - length);
        }

        const wholeLengths = onPhrases.filter(index => MIX_LENGTHS.includes(stopIndex - index));

        return best(wholeLengths) ?? best(onPhrases) ?? best(onBars) ?? stopIndex - MIX_BEATS;
    };

    // The bars that could end the left phrase, with their scores: only phrase starts if onPhrases.
    const getLeftPhraseScores = (a, numBeats, onPhrases) => {

        const scores = new Map();

        for (const key of barIndexes(a)) {

            if (onPhrases && !isPhraseStart(a, key)) continue;

            if (numBeats - key < 128) continue;

            if (key < 64) continue;

            if (key > 64 * 3) break;

            const score4 = getPh(a, key, 4);
            const score16 = getPh(a, key, 16);

            if (score4 > 0 && score16 > 0) scores.set(key, score16 / Math.pow(key, LEFT_PHRASE_NEARNESS));
        }

        return scores;
    };

    /**
     * The right phrase, the outgoing track's part of a mix: it ends on the bar most favoured by
     * the 4 and 16-beat phrase scores 64 beats before it and nearness to the end, and starts 16
     * or 8 bars before that (after the left phrase), where the 4-beat phrase score is highest.
     *
     * Unlike BeatMap's, it ends on a phrase start (see chooseGrid), and starts on one too.
     */
    const determineRightPhrase = (a) => {

        const numBeats = a.beats.length;
        let scores = new Map();

        // On a phrase start in the second half of the track, so that most of it is played; or else (if
        // there's no mix-out there) on any phrase start, or on any bar.
        for (const [onPhrases, earliest] of [[true, numBeats / 2], [true, 0], [false, 0]]) {

            scores = getRightPhraseScores(a, numBeats, onPhrases, earliest);

            if (scores.size) break;
        }

        if (scores.size === 0) throw new AnalysisFailure("No mix-out found");

        const phraseBeatIndex = entryWithMaxValue(scores);
        const startIndex = chooseMixStart(a, phraseBeatIndex, SHORTER_MIX_OUT_MARGIN, index => a.extendedBeats.has(index) && a.extendedBeats.get(index) > a.leftPhrase.stopPos);
        let fitBeats = phraseBeatIndex - startIndex;

        if (phraseBeatIndex >= a.extendedLast) fitBeats -= (phraseBeatIndex - a.extendedLast) + 1;

        if (!a.extendedBeats.has(startIndex) || !a.extendedBeats.has(phraseBeatIndex)) throw new AnalysisFailure("No mix-out found");

        a.rightPhrase = makePhrase(a, startIndex, phraseBeatIndex, fitBeats);
    };

    // The bars that could end the right phrase, with their scores: only phrase starts if onPhrases,
    // and only those 64 beats or more after the earliest beat index.
    const getRightPhraseScores = (a, numBeats, onPhrases, earliest) => {

        const scores = new Map();

        for (const key of barIndexes(a)) {

            if (onPhrases && !isPhraseStart(a, key)) continue;

            if (key - MIX_BEATS < earliest) continue;

            // With room for its start (16 beats at least) after the left phrase.
            if (!a.extendedBeats.has(key - 16) || a.extendedBeats.get(key - 16) <= a.leftPhrase.stopPos) continue;

            const score4 = getPh(a, key - 64, 4);
            const score16 = getPh(a, key - 64, 16);

            if (score4 > 0 && score16 > 0) {

                const dist = 100 * (numBeats - key) / numBeats;

                // BeatMap divides by the distance from the end, which is 0 or less at the last
                // beat and beyond: those are left out, as they'd always win.
                if (dist > 0) scores.set(key, score4 * score16 / dist);
            }
        }

        return scores;
    };

    const entryWithMaxValue = (map) => {

        let bestKey = null;
        let bestValue = -Infinity;

        for (const [key, value] of map) {

            if (value > bestValue) {

                bestValue = value;
                bestKey = key;
            }
        }

        return bestKey;
    };

    // ---------------------------------------------------------------------------------------
    // The bar and phrase grid (not in BeatMap)
    // ---------------------------------------------------------------------------------------

    // The beats in a phrase: 4 bars.
    const PHRASE_BEATS = 16;

    // The first FFT bin of each band that a beat's sound is measured in, closer together the lower
    // they are; and the last band's end.
    const SOUND_BANDS = [1, 2, 3, 4, 6, 8, 11, 15, 20, 27, 36, 48, NUM_FREQS];

    // The numbers of beats either side of a beat over which its section changes are looked for, and
    // the most evidence one can be, so that one big change (as at the end of a track) doesn't
    // outweigh all the rest.
    const SECTION_WIDTHS = [4, 8, 16];
    const SECTION_CHANGE_LIMIT = 1.5;

    // How much of a section change's evidence goes to the beats either side of it, as fills and
    // pick-ups often move where it's found by a beat.
    const SECTION_CHANGE_SPREAD = 0.5;

    // The numbers of beats of the phrase scores that are evidence of the phrase grid.
    const GRID_PHRASE_SCORES = [8, 16];

    // What it counts for a phrase grid, in standard deviations of the music's evidence, that the
    // sound starts on one of its phrases, or on one of its downbeats; and that BeatMap's downbeats are
    // its downbeats.  Tracks nearly always start on a phrase, whether or not they start with a beat.
    const START_ON_PHRASE = 5;
    const START_ON_DOWNBEAT = 2;
    const BEATMAP_DOWNBEAT = 1;

    // How much quieter than the track on the whole (in decibels) its sound may start, and how far (in
    // beats) from a beat, for it to have started on that beat.
    const START_LEVEL = -35;
    const START_TOLERANCE = 0.15;

    // How many of the bars with the most evidence of starting a phrase scale it: their mean is 1.
    const STRONG_BOUNDARIES = 10;

    // How many bars either side a bar's evidence of starting a phrase is measured against.
    const PHRASE_CONTEXT_BARS = 4;

    // The most evidence of starting a phrase a bar can have, so that one big change (as at the end
    // of a track) doesn't outweigh all the rest.
    const PHRASE_EVIDENCE_LIMIT = 1.5;

    // What it costs the phrase grid to slip (for a phrase a bar or more longer or shorter than 4
    // bars), in strong section boundaries: it slips only where more evidence than this says so.
    // That's a lot, as nearly every track keeps to one grid throughout, however much its sound
    // changes on other bars.
    const PHRASE_SLIP_COST = 6;

    // What it costs where the music either side of the slip matches far better slipped: from PHRASE_SLIP_COST,
    // with the match (see getSlipMatches) up to WEAK_SLIP_MATCH better, to this, from STRONG_SLIP_MATCH.  Not
    // nothing, as there must be some evidence of a phrase starting there too.
    const MATCHED_SLIP_COST = 1.5;
    const WEAK_SLIP_MATCH = 0.3;
    const STRONG_SLIP_MATCH = 0.5;

    // How many beats either side of a bar are matched, and how many of the best matches count.
    const SLIP_MATCH_REACH = 96;
    const SLIP_MATCHES = 4;

    // What it costs less for each unit of evidence there is of both the old grid's last phrase, 1 or 2 bars before
    // the slip, and the new grid's first (that of whichever has less): a short phrase between two clear
    // changes, such as a break, is the commonest reason for the grid to slip.
    const SHORT_PHRASE_DISCOUNT = 3.5;

    // For a steady pattern of changes to give way to another (see getPatternChange): how many bars apart the changes
    // are, how many of them to look at on each side, how many of those must have some evidence, and how much; how
    // far each pattern must outweigh the other on its own side, from 0 to 1; how many bars from there the
    // grid may slip; and what it costs to.
    const PATTERN_BARS = 8;
    const PATTERN_CHANGES = 8;
    const MIN_PATTERN_CHANGES = 5;
    const MIN_PATTERN_EVIDENCE = 0.1;
    const MIN_PATTERN_CONTRAST = 0.5;
    const PATTERN_SLIP_REACH = 8;
    const PATTERN_SLIP_COST = 1;

    // The evidence where the kicks return after dropping out (see getKickReturns) of a phrase starting there, or being
    // halfway through; and, in standard deviations as for START_ON_PHRASE, for the main grid.
    // Half a bar off the main grid, it's of a phrase starting there, and enough to slip twice, onto it and back,
    // as only then may it slip by a half bar.
    const KICK_RETURN_EVIDENCE = 4;
    const KICK_RETURN_ON_PLACE = 1.5;
    const HALF_BAR_RETURN_EVIDENCE = 15;

    // For the kicks to drop out and return: how many beats they must be steady for on both sides, how many they
    // may be out for, the least they must thump (see getThump), how many times
    // stronger they may be on one side than the other, and how much of that there may be on the beats without
    // them, and must be on those with them.
    const KICK_RETURN_BEATS = 16;
    const MIN_KICK_GAP = 2;
    const MAX_KICK_GAP = 8;
    const MIN_RETURN_THUMP = 1;
    const MAX_RETURN_CHANGE = 2;
    const KICK_GAP_SHARE = 0.25;
    const KICK_PRESENT_SHARE = 0.4;

    // How much evidence there must be of a phrase starting a bar before the grid slips for that bar to be a
    // phrase of its own.
    const SHORT_PHRASE_EVIDENCE = 0.8;

    // What it costs, for each phrase, to be half a bar off the track's main grid, which the whole track's music
    // favours, so that the grid goes back to it; and to start the track so, as with half a bar before its first
    // downbeat, which is less than slipping there.
    const OFF_MAIN_BARS_COST = 0.25;
    const HALF_BAR_START_COST = 3;

    // How many times the evidence where the grid slips by half a bar counts: a bar is cut short for a change in the
    // music, so it's where there is one.
    const HALF_BAR_SLIP_EVIDENCE = 2;

    /**
     * Gets each beat's sound, as the logs of its bands' mean magnitudes, from the beat to the
     * next: SOUND_BANDS and, for the hi-hats and cymbals, all above them.
     */
    const getBeatSounds = (a) => {

        const magnitudes = a.fft.magnitudes;
        const highBand = SOUND_BANDS.length - 1;
        const sounds = [];

        for (let i = 0; i + 1 < a.beats.length; i++) {

            const start = Math.max(0, toInt(a.beats[i]));
            const stop = Math.min(a.trackLength, toInt(a.beats[i + 1]));
            const bands = new Array(SOUND_BANDS.length).fill(0);

            for (let s = start; s < stop; s++) {

                for (let band = 0; band < highBand; band++) {

                    for (let f = SOUND_BANDS[band]; f < SOUND_BANDS[band + 1]; f++) bands[band] += magnitudes[s * NUM_FREQS + f];
                }

                bands[highBand] += a.highs[s];
            }

            sounds.push(bands.map(total => Math.log(1 + total / Math.max(1, stop - start))));
        }

        return sounds;
    };

    /**
     * Gets how different the sound of the width beats from a beat is from that of the width beats
     * before it, or 0 where there aren't enough beats.
     */
    const getSoundChange = (sounds, index, width) => {

        if (index - width < 0 || index + width > sounds.length) return 0;

        let change = 0;

        for (let band = 0; band < sounds[0].length; band++) {

            let before = 0;
            let after = 0;

            for (let j = 0; j < width; j++) {

                before += sounds[index - width + j][band];
                after += sounds[index + j][band];
            }

            change += Math.abs(after - before) / width;
        }

        return change;
    };

    const mod = (value, divisor) => ((value % divisor) + divisor) % divisor;

    /**
     * Gets each beat's section change over width beats either side, as evidence of a section
     * starting there: how much more than is typical its sound changes, if that's more than at any
     * beat near it, and otherwise 0; with some of it on the beats either side.
     */
    const getSectionChanges = (sounds, width) => {

        const changes = sounds.map((_, index) => getSoundChange(sounds, index, width));
        const typical = getMedian(changes.filter(change => change > 0)) || 1;
        const reach = Math.min(7, width * 2);

        const peaks = changes.map((change, index) => {

            if (change <= typical) return 0;

            for (let other = index - reach; other <= index + reach; other++) if (changes[other] > change) return 0;

            return Math.min(SECTION_CHANGE_LIMIT, Math.sqrt(change / typical - 1));
        });

        return peaks.map((peak, index) => Math.max(peak, SECTION_CHANGE_SPREAD * Math.max(peaks[index - 1] || 0, peaks[index + 1] || 0)));
    };

    /**
     * Gets the beats' mean value at each place in a 4-bar phrase, counting from beat 0, in standard
     * deviations from the places' mean.
     */
    const getPhrasePlaceScores = (values) => {

        const totals = new Array(PHRASE_BEATS).fill(0);
        const counts = new Array(PHRASE_BEATS).fill(0);

        values.forEach((value, index) => {

            totals[index % PHRASE_BEATS] += value;
            counts[index % PHRASE_BEATS]++;
        });

        const means = totals.map((total, place) => total / (counts[place] || 1));
        const mean = means.reduce((sum, value) => sum + value, 0) / PHRASE_BEATS;
        const deviation = Math.sqrt(means.reduce((sum, value) => sum + (value - mean) ** 2, 0) / PHRASE_BEATS) || 1;

        return means.map(value => (value - mean) / deviation);
    };

    /**
     * Gets the beat index (before beat 0, if it's negative) that the track's sound starts on, or null
     * if it doesn't start on one.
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

        const threshold = energies.reduce((sum, energy) => sum + energy, 0) / energies.length * Math.pow(10, START_LEVEL / 10);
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
     * Gets which beat of the first 16 starts a phrase (and so which are downbeats too): the one with
     * the most evidence for the phrases every 4 bars from it.  That's the section changes on their
     * starts, and the phrase scores there; the sound starting on one; the kicks returning on one or halfway through
     * one (see getKickReturns); and BeatMap's downbeat, beat 0.
     * It's all from the whole track, as any one section change may be a bar or more from a phrase's
     * start: a fill before it, or an instrument coming in part of the way through.
     */
    const choosePhrasePlace = (a, sounds, startBeat, kickReturns) => {

        const scores = new Array(PHRASE_BEATS).fill(0);
        const add = (values) => getPhrasePlaceScores(values).forEach((score, place) => { scores[place] += score; });

        for (const width of SECTION_WIDTHS) add(getSectionChanges(sounds, width));

        for (const numBeats of GRID_PHRASE_SCORES) add(a.beats.map(beat => Math.max(0, getPhraseScore(a, beat, beatLengthAt(a, beat), numBeats))));

        for (let place = 0; place < PHRASE_BEATS; place++) {

            if (startBeat !== null && mod(startBeat, PHRASE_BEATS) === place) scores[place] += START_ON_PHRASE;
            if (startBeat !== null && mod(startBeat - place, 4) === 0) scores[place] += START_ON_DOWNBEAT;
            if (place % 4 === 0) scores[place] += BEATMAP_DOWNBEAT;

            // One return alone may be after the grid has slipped, so only those that agree with another count.
            const numReturns = kickReturns.filter(half => mod(half * 2 - place, PHRASE_BEATS / 2) === 0).length;
            scores[place] += KICK_RETURN_ON_PLACE * Math.max(0, numReturns - 1);
        }

        return scores.indexOf(Math.max(...scores));
    };

    /**
     * Gets each half bar's evidence of starting a phrase: how much more than is typical the sound of
     * the 4 beats from it differs from the 4 before (or, for less, of those from a beat
     * or two either side, as fills and risers before a section often move where it's found); and
     * then how much more that is than those whole bars from it, as many tracks change a little every
     * bar.  As the square root, so that one big change doesn't outweigh several smaller ones, of
     * it scaled so that the strongest bars' (away from the track's ends) is 1 on the whole, and
     * at most PHRASE_EVIDENCE_LIMIT.
     */
    const getPhraseEvidence = (sounds, numHalfBars) => {

        const changes = [];

        for (let i = 0; i <= sounds.length; i++) changes.push(getSoundChange(sounds, i, 4));

        const typical = getMedian(changes.filter(change => change > 0));
        const excess = (index) => index >= 0 && index < changes.length ? Math.max(0, changes[index] - typical) : 0;
        const raw = [];

        for (let half = 0; half < numHalfBars; half++) {

            const i = half * 2;

            raw.push(Math.max(excess(i), 0.75 * Math.max(excess(i - 1), excess(i + 1)), 0.5 * Math.max(excess(i - 2), excess(i + 2))));
        }

        // How much more than the median of those whole bars from it.
        const contrast = raw.map((value, half) => {

            const around = [];

            for (let bars = -PHRASE_CONTEXT_BARS; bars <= PHRASE_CONTEXT_BARS; bars++) {

                const other = half + bars * 2;

                if (bars && other >= 0 && other < numHalfBars) around.push(raw[other]);
            }

            return Math.max(0, value - (around.length ? getMedian(around) : 0));
        });

        const strongest = contrast.filter((_, half) => half % 2 === 0).slice(2, -2).filter(value => value > 0).sort((x, y) => y - x).slice(0, STRONG_BOUNDARIES);
        const scale = strongest.length ? strongest.reduce((sum, value) => sum + value, 0) / strongest.length : 1;

        return contrast.map(value => Math.min(PHRASE_EVIDENCE_LIMIT, Math.sqrt(value / scale)));
    };

    /**
     * Gets the beats that the kicks return on after dropping out: with a kick on each of the KICK_RETURN_BEATS
     * beats before they do and from then on (but for one, perhaps), and none on the 2 beats or more
     * between.  They nearly always return at the start of a phrase, or else halfway through one, to the beat.
     *
     * @param {number[]} beats - The beats, on their kicks (see getBeatsOnKicks).
     */
    const getKickReturns = (beats, envelopes) => {

        const thumps = beats.map(beat => getThump(envelopes, [beat]));
        const returns = [];

        for (let gap = MIN_KICK_GAP; gap <= MAX_KICK_GAP; gap++) {

            for (let index = gap + KICK_RETURN_BEATS; index + KICK_RETURN_BEATS <= beats.length; index++) {

                const before = thumps.slice(index - gap - KICK_RETURN_BEATS, index - gap);
                const between = thumps.slice(index - gap, index);
                const after = thumps.slice(index, index + KICK_RETURN_BEATS);
                const typical = Math.min(getMedian(before), getMedian(after));

                // Not where they come back much weaker or stronger, which is another sound.
                if (typical * MAX_RETURN_CHANGE < Math.max(getMedian(before), getMedian(after))) continue;
                if (typical < MIN_RETURN_THUMP || Math.max(...between) > typical * KICK_GAP_SHARE) continue;

                const hasKick = (thump) => thump >= typical * KICK_PRESENT_SHARE;
                const isSteady = (values) => values.filter(hasKick).length >= KICK_RETURN_BEATS - 1;

                if (isSteady(before) && isSteady(after) && hasKick(before[before.length - 1]) && after[0] >= getMedian(after)) returns.push(index);
            }
        }

        return returns;
    };

    /**
     * Gets, for each bar, how much better the music after it matches the music before it with the phrases
     * slipped there by 1, 2 or 3 bars than without (as a list by bars), from 0 to 1: the similarity of the
     * most alike 4-bar stretches either side of it, by how their beats' sounds differ from those around them.
     */
    const getSlipMatches = (sounds, numBars) => {

        const count = sounds.length;
        const width = PHRASE_BEATS;

        const patterns = sounds.map((sound, i) => {

            const around = sounds.slice(Math.max(0, i - width / 2), i + width / 2);

            return sound.map((value, band) => value - around.reduce((sum, other) => sum + other[band], 0) / around.length);
        });

        const runningTotal = (values) => {

            const totals = [0];

            for (const value of values) totals.push(totals[totals.length - 1] + value);

            return totals;
        };

        const product = (x, y) => x.reduce((sum, value, band) => sum + value * y[band], 0);
        const energies = runningTotal(patterns.map(pattern => product(pattern, pattern)));

        // By how many beats apart they are, a whole number of bars, how alike the stretches from each beat and
        // from that many beats before it are.
        const similarities = new Map();

        for (let lag = width; lag <= SLIP_MATCH_REACH * 2 - width; lag += 4) {

            const products = runningTotal(patterns.map((pattern, i) => i >= lag ? product(pattern, patterns[i - lag]) : 0));
            const values = new Float32Array(count);

            for (let i = lag; i + width <= count; i++) {

                values[i] = (products[i + width] - products[i]) / Math.sqrt((energies[i + width] - energies[i]) * (energies[i - lag + width] - energies[i - lag]) || 1);
            }

            similarities.set(lag, values);
        }

        const matches = [];

        for (let bar = 0; bar < numBars; bar++) {

            const index = bar * 4;
            const found = [[], [], [], []];

            for (const [lag, values] of similarities) {

                const from = Math.max(index, index - SLIP_MATCH_REACH + lag);
                const to = Math.min(count, index + SLIP_MATCH_REACH) - width;

                // The one before it ends by the bar.
                for (let i = from; i <= to && i - lag + width <= index; i++) if (i >= lag) found[lag / 4 % 4].push(values[i]);
            }

            // The mean of the best few, or 0 with too few.
            const [unslipped, ...slipped] = found.map(values => values.length < SLIP_MATCHES ? 0 :
                values.sort((x, y) => y - x).slice(0, SLIP_MATCHES).reduce((sum, value) => sum + value, 0) / SLIP_MATCHES);

            const isEnough = found[0].length >= SLIP_MATCHES;

            matches.push([0, ...slipped.map(value => isEnough ? Math.max(0, value - unslipped) : 0)]);
        }

        return matches;
    };

    /**
     * Gets where a steady pattern of changes, one every 8 bars, most clearly gives way to another that's 1 to 3 bars
     * off its phrases, if it does.  In a quiet track no one change is clear enough for the grid to slip, but
     * such a pattern before and after is.
     *
     * @param {number[]} evidence - Each half bar's evidence of starting a phrase.
     * @returns {{half: number, from: number, to: number}|null} The half bar, and the phases before and after it.
     */
    const getPatternChange = (evidence) => {

        // The last 2 bars don't count, as the track stopping looks like a change.
        const bars = evidence.filter((_, half) => half % 2 === 0).slice(0, -2);
        const PHRASE_BARS = PHRASE_BEATS / 4;
        const reach = PATTERN_BARS * PATTERN_CHANGES;
        const offsets = Array.from({ length: PATTERN_BARS }, (_, offset) => offset);

        const getPatterns = (start, end) => offsets.map(offset => {

            const values = [];

            for (let bar = Math.max(0, start) + mod(offset - Math.max(0, start), PATTERN_BARS); bar < Math.min(end, bars.length); bar += PATTERN_BARS) values.push(bars[bar]);

            return {
                total: values.reduce((sum, value) => sum + value, 0),
                isSteady: values.filter(value => value > MIN_PATTERN_EVIDENCE).length >= MIN_PATTERN_CHANGES
            };
        });

        // How far a pattern outweighs those of another grid, which could be on either of its phrases.
        const getContrast = (patterns, own, other) => {

            const total = patterns[own].total;
            const otherTotal = Math.max(patterns[other].total, patterns[mod(other + PHRASE_BARS, PATTERN_BARS)].total);

            return (total - otherTotal) / (total + otherTotal);
        };

        let best = null;

        for (let bar = PATTERN_BARS; bar < bars.length - PATTERN_BARS; bar++) {

            const before = getPatterns(bar - reach, bar);
            const after = getPatterns(bar, bar + reach);

            for (const from of offsets.filter(offset => before[offset].isSteady)) {

                for (const to of offsets.filter(offset => after[offset].isSteady && mod(offset - from, PHRASE_BARS) !== 0)) {

                    const contrast = Math.min(getContrast(before, from, to), getContrast(after, to, from));

                    if (contrast >= MIN_PATTERN_CONTRAST && contrast > (best?.contrast ?? 0)) {

                        best = { half: bar * 2, from: (from % PHRASE_BARS) * 2, to: (to % PHRASE_BARS) * 2, contrast };
                    }
                }
            }
        }

        return best;
    };

    /**
     * Gets, for each half bar, which half bar of the 4-bar phrase grid (0 to 7) starts phrases there: the
     * path through the track that takes in the most evidence of phrases starting on the half bars it
     * says start them, less PHRASE_SLIP_COST each time it slips, so that it follows the music
     * where a phrase is a bar or more longer or shorter than the rest (an extra bar, a 5-bar
     * phrase), but not on a whim.  It costs less where the music either side of the slip matches when slipped
     * (see getSlipMatches), or where there's a short phrase before it (see SHORT_PHRASE_DISCOUNT),
     * or where a steady pattern of changes gives way to another (see getPatternChange).  It slips only onto one that starts a phrase on the new grid,
     * and then keeps to that grid for a phrase at least, so as not to follow changes every bar.
     *
     * @param {number[]} evidence - Each half bar's evidence of starting a phrase.
     * @param {number} mainPhase - The phase of the track's main grid.
     * @param {number[]} kickReturns - The half bars the kicks return on (see getKickReturns), where phrases start or are
     * halfway through; only with one that's half a bar off the main grid may it slip by a half bar.
     * @param {number[][]} slipMatches - How much better the music matches slipped, by bar (see getSlipMatches).
     */
    const getPhrasePhases = (evidence, mainPhase, kickReturns, slipMatches) => {

        const count = evidence.length;

        if (!count) return [];

        // The states: the phase, and the half bars since the grid last slipped (up to a phrase, settled).
        const PHASES = PHRASE_BEATS / 2;
        const canHalveBars = kickReturns.some(half => mod(half - mainPhase, 2) !== 0);
        const SETTLED = PHASES;
        const state = (phase, since) => phase * (SETTLED + 1) + since;
        const stateCount = PHASES * (SETTLED + 1);
        const phases = Array.from({ length: PHASES }, (_, phase) => phase).filter(phase => canHalveBars || phase % 2 === 0);

        const pattern = getPatternChange(evidence);

        const getSlipCost = (half, phase, other) => {

            if (pattern && phase === pattern.from && other === pattern.to && Math.abs(half - pattern.half) <= PATTERN_SLIP_REACH * 2) return PATTERN_SLIP_COST;

            const slip = mod(other - phase, PHASES);
            const match = slip % 2 === 0 && half % 2 === 0 ? slipMatches[half / 2]?.[slip / 2] || 0 : 0;
            const share = Math.max(0, Math.min(1, (match - WEAK_SLIP_MATCH) / (STRONG_SLIP_MATCH - WEAK_SLIP_MATCH)));

            const matchedCost = PHRASE_SLIP_COST + (MATCHED_SLIP_COST - PHRASE_SLIP_COST) * share;

            // The half bars since the old grid's last phrase started.
            const since = mod(half - phase, PHASES);
            // Not near the end, where the track stopping looks like a change.
            const isShortPhrase = (since === 2 || since === 4) && half + PHASES <= evidence.length;
            const shortPhraseCost = isShortPhrase ? PHRASE_SLIP_COST - SHORT_PHRASE_DISCOUNT * Math.min(evidence[half - since] || 0, evidence[half]) : PHRASE_SLIP_COST;

            return Math.min(matchedCost, shortPhraseCost);
        };

        let totals = new Array(stateCount).fill(-Infinity);
        const from = [];

        const isOffMainBars = (phase) => mod(phase - mainPhase, 2) !== 0;
        const getStartCost = (phase) => phase === mainPhase || phase === pattern?.from ? 0 : isOffMainBars(phase) ? HALF_BAR_START_COST : PHRASE_SLIP_COST;

        const getGain = (half, phase) => {

            const place = mod(half - phase, PHASES);
            const isReturn = kickReturns.includes(half);

            if (isOffMainBars(phase)) return place === 0 ? evidence[half] + (isReturn ? HALF_BAR_RETURN_EVIDENCE : 0) - OFF_MAIN_BARS_COST : 0;

            return (place === 0 ? evidence[half] : 0) + (isReturn && place % (PHASES / 2) === 0 ? KICK_RETURN_EVIDENCE : 0);
        };

        for (const phase of phases) totals[state(phase, SETTLED)] = getGain(0, phase) - getStartCost(phase);

        from.push(new Array(stateCount).fill(-1));

        for (let half = 1; half < count; half++) {

            const next = new Array(stateCount).fill(-Infinity);
            const back = new Array(stateCount).fill(-1);

            const offer = (to, total, previous) => {

                if (total > next[to]) {

                    next[to] = total;
                    back[to] = previous;
                }
            };

            for (const phase of phases) {

                const gain = getGain(half, phase);

                for (let since = 0; since <= SETTLED; since++) {

                    const total = totals[state(phase, since)];

                    if (total === -Infinity) continue;

                    // On the same grid.
                    offer(state(phase, Math.min(SETTLED, since + 1)), total + gain, state(phase, since));

                    // Slipping, once settled, onto a grid that starts a phrase on this half bar.
                    const other = mod(half, PHASES);

                    if (since === SETTLED && other !== phase && phases.includes(other)) {

                        const extra = mod(other - phase, 2) !== 0 ? evidence[half] * (HALF_BAR_SLIP_EVIDENCE - 1) : 0;

                        offer(state(other, 0), total - getSlipCost(half, phase, other) + getGain(half, other) + extra, state(phase, since));
                    }
                }
            }

            totals = next;
            from.push(back);
        }

        const result = new Array(count);
        let at = totals.indexOf(Math.max(...totals));

        for (let half = count - 1; half >= 0; half--) {

            result[half] = Math.floor(at / (SETTLED + 1));
            at = from[half][at];
        }

        return result;
    };

    /**
     * Gets the downbeats from the half bars' phrase grid phases: every fourth beat, but where the grid slips by
     * a half bar, which leaves a bar of 2 beats before the phrase it slips onto.
     */
    const downbeatsFromPhases = (phases) => {

        const downbeats = [];

        phases.forEach((phase, half) => { if (mod(half - phase, 2) === 0) downbeats.push(half * 2); });

        return downbeats;
    };

    /**
     * Gets the phrase starts from the half bars' phrase grid phases: those that the phase there
     * says start one, but where the grid slips a bar later, not the old grid's last start (which
     * would leave a phrase of one bar), so that the phrase before is 5 bars long, unless the evidence there is
     * strong too, as for a bar's break before the next phrase.  Shorter phrases
     * of 2 or 3 bars are kept as phrases of their own;
     * and, of those, the ones that start 8-bar phrases: every other one, from whichever of the
     * first two each stretch of the grid's evidence favours.
     */
    const phraseStartsFromPhases = (phases, evidence) => {

        const starts = [];
        const stretches = [];

        phases.forEach((phase, half) => {

            if (mod(half - phase, PHRASE_BEATS / 2) !== 0) return;

            const isSlip = half > 0 && phases[half - 1] !== phase;

            // The old grid's start a bar or less before the slip goes.
            if (isSlip && starts.length && half * 2 - starts[starts.length - 1] <= 4 && evidence[starts[starts.length - 1] / 2] < SHORT_PHRASE_EVIDENCE) {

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

        return mod(half - a.phrasePhases[half < 0 ? 0 : count - 1], PHRASE_BEATS / 2) === 0;
    };

    /**
     * Puts the downbeats where the music says they are, by adding (or, at the very start of the
     * track, dropping) beats before the first so that it's a downbeat, and finds the phrase grid
     * through the track, and the downbeats by it.
     */
    const chooseGrid = (a, left, right, envelopes) => {

        let sounds = getBeatSounds(a);
        let beatsOnKicks = getBeatsOnKicks(a, envelopes);
        let place = choosePhrasePlace(a, sounds, getStartBeat(a, left, right), getKickReturns(beatsOnKicks, envelopes));

        const downbeat = place % 4;

        if (downbeat) {

            // Beats added before the first, at the first bar's beat length, as far as the track
            // goes back, and any beats before the downbeat left over dropped.  One found a little
            // before the start of the track is at its start.
            const beatLength = (a.beats[4] - a.beats[0]) / 4;
            const added = [];

            for (let i = 1; i <= 4 - downbeat && a.beats[0] - beatLength * i >= -beatLength * START_TOLERANCE; i++) added.unshift(Math.max(0, a.beats[0] - beatLength * i));

            const isAdding = added.length === 4 - downbeat;

            a.beats = isAdding ? [...added, ...a.beats] : a.beats.slice(downbeat);
            place += isAdding ? 4 - downbeat : -downbeat;
            a.beatyBits = beatyBitsFromBeats(a);
            generateExtendedBeats(a);

            sounds = getBeatSounds(a);
            beatsOnKicks = getBeatsOnKicks(a, envelopes);

            a.warnings.push("Downbeat moved by " + downbeat + " beat" + (downbeat === 1 ? "" : "s") + ", by the music");
        }

        const numHalfBars = Math.ceil(a.beats.length / 2);

        // Where the kicks return and what matches are found with the beats on the kicks, as they'll end up.
        const kickReturns = getKickReturns(beatsOnKicks, envelopes).filter(index => index % 2 === 0).map(index => index / 2);
        const slipMatches = getSlipMatches(getBeatSounds({ ...a, beats: beatsOnKicks }), Math.ceil(numHalfBars / 2));

        a.phraseEvidence = getPhraseEvidence(sounds, numHalfBars);

        a.phrasePhases = getPhrasePhases(a.phraseEvidence, mod(place / 2, PHRASE_BEATS / 2), kickReturns, slipMatches);
        a.phrases = phraseStartsFromPhases(a.phrasePhases, a.phraseEvidence);
        a.downbeats = downbeatsFromPhases(a.phrasePhases);

        const slips = a.phrasePhases.filter((phase, half) => half > 0 && phase !== a.phrasePhases[half - 1]).length;

        if (slips) a.warnings.push("The phrases slip " + slips + " time" + (slips === 1 ? "" : "s") + " (a phrase longer or shorter than 4 bars)");
    };

    // ---------------------------------------------------------------------------------------
    // Beats on the kicks (not in BeatMap)
    // ---------------------------------------------------------------------------------------

    // How far either side of a beat (in milliseconds) its kick's onset is looked for.
    const KICK_SEARCH_MS = 30;

    // How far either side of the beats (in milliseconds) the kicks are also looked for, as the
    // beats may be early or late throughout by more than the close search reaches: short of a
    // sixteenth note, as a bass line's notes there are often more regular than the kicks.  How many
    // of the commonest distances there are tried.  And when one is taken: only if kicks are found
    // where the beats are for fewer than KICK_NEAR_SHARE of them, and at the distance for many
    // times as many beats (KICK_SHIFT_MARGIN), and for KICK_SHIFT_SHARE of them at least.
    const KICK_WIDE_SEARCH_MS = 75;
    const KICK_SHIFT_CANDIDATES = 4;
    const KICK_NEAR_SHARE = 0.5;
    const KICK_SHIFT_MARGIN = 1.5;
    const KICK_SHIFT_SHARE = 0.25;

    // How sharp the attacks must be at the distance for it to be taken, against those where the beats
    // are: a bass line's notes may be more regular than the kicks, but they start more softly.
    const KICK_SHIFT_SHARPNESS = 0.95;

    // And how much of a thump (see getThump) there must be at the distance, against that where the beats are: with
    // much less, what's there is something after the kick, such as a clap.
    const KICK_SHIFT_THUMP = 0.5;

    // And how one distance is chosen over another: the one with kicks for more beats, unless the other has
    // nearly as many (KICK_SHARPER_COUNT times) and its attacks are clearly sharper (KICK_SHARPER times),
    // with at least as much of a thump, as a bass line's rises may be a little more regular than the kicks (and
    // a clap or hat just after them sharper).
    const KICK_SHARPER_COUNT = 0.8;
    const KICK_SHARPER = 1.15;

    // How much the low band's log energy must rise over 4 milliseconds for a kick's onset: about
    // 4.5 times.
    const KICK_RISE = 1.5;

    // How much quieter (as a log of energy) than the track's typical kick a kick may be: 10 times
    // (as the relative rise alone finds them in the faint low end of quiet passages).
    const KICK_LEVEL_RANGE = Math.log(10);

    // How many beats either side of a beat its position is fitted to, and the fewest of them that
    // must have kicks for the fit to be used.
    const KICK_FIT_BEATS = 8;
    const MIN_KICKS = 6;

    // How far (in slices: about 8 ms) an onset may be from the line through those of the beats around it to
    // count towards it, and the share of them that must be that close for the line to be used: with more
    // scattered than that, they're not one beat's kicks, such as off-beat bass notes or claps where the beats
    // aren't on the kicks.
    const MAX_KICK_SCATTER = 0.69;
    const MIN_CLOSE_SHARE = 0.7;

    // The tempo is taken to be the same throughout a part of a track (see getSteadySections) with at least
    // STEADY_SECTION_BEATS beats fitted to kicks, when STEADY_CLOSE_SHARE of them are within STEADY_TOLERANCE
    // (in slices: about 6 ms) of one line.  It's extended STEADY_STEP_BEATS at a time, and to the
    // track's start or end over beats without kicks only if, as first found, they're within
    // STEADY_BEATS_TOLERANCE (about 60 ms) of the line.
    const STEADY_SECTION_BEATS = 32;
    const STEADY_STEP_BEATS = 8;
    const STEADY_CLOSE_SHARE = 0.95;
    const STEADY_TOLERANCE = 0.52;
    const STEADY_BEATS_TOLERANCE = 5.2;

    // Kicks are clear (see countClearKicks) where, over CLEAR_KICK_BEATS beats, there's this much of a thump (see
    // getThump) on them, and this many times what there is half a beat from them, with attacks at least as
    // sharp: as where the kick plays without the bass.  An off-beat bass line has less, or starts more softly.
    const CLEAR_KICK_BEATS = 32;
    const CLEAR_KICK_THUMP = 3;
    const CLEAR_KICK_MARGIN = 3;

    // The beats are moved half a beat if the kicks are clear there in this many places at least, and in
    // this many times as many as where they are.
    const MIN_CLEAR_KICKS = 2;
    const OFF_BEAT_MARGIN = 2;

    // For the beats to have slipped half a beat between two steady sections: the most beats between them, how
    // much their tempos may differ (as a fraction), and how far from a half the number of beats may be (or, for
    // them to be counted again, from a whole number).
    const MAX_SLIP_BEATS = 64;
    const SLIP_TEMPO_TOLERANCE = 0.001;
    const SLIP_TOLERANCE = 0.1;

    // The most times the number of beats between two steady sections is put right (see recountBeats).
    const MAX_RECOUNTS = 8;

    // And how many of the beats on kicks must still be on them then.
    const RECOUNT_KICK_SHARE = 0.95;

    // The tempo of a steady section of MIN_CARRIED_FROM_BEATS or more is carried beyond it (see carrySteadyTempo) to
    // MIN_CARRIED_BEATS or more, moved by up to MAX_CARRY_SHIFT_MS, where MIN_CARRIED_ATTACK_SHARE of them then
    // have an attack within CARRY_ATTACK_MS, and those are CARRIED_SHARPER times as sharp as at the beats
    // found.  It has to be that close, as in busy music there's some attack within a few more of anywhere.
    const MIN_CARRIED_FROM_BEATS = 128;
    const MIN_CARRIED_BEATS = 32;
    const MAX_CARRY_SHIFT_MS = 25;
    const CARRY_ATTACK_MS = 2;
    const MIN_CARRIED_ATTACK_SHARE = 0.8;
    const CARRIED_SHARPER = 1.15;

    // How far before the low band's onset (in milliseconds) a kick's attack, the click at its start
    // that the whole band hears first, is looked for, and how much the whole band's log energy
    // must rise over 2 milliseconds for one: about 1.6 times.
    const KICK_ATTACK_MS = 15;
    const KICK_ATTACK_RISE = 0.7;

    // The fewest kicks' attacks that must be found to move the onsets to them, and how far apart
    // (in slices: about 12 ms, between the quartiles) they may be.
    const MIN_ATTACKS = 16;
    const MAX_ATTACK_SPREAD = 1.03;

    /**
     * Gets the log energy every millisecond of the low band (below about 120 Hz, the kick and
     * bass), averaged over five, and of the whole band, averaged over three, for the kicks' attacks.
     */
    const getKickEnvelopes = (left, right) => {

        const step = SAMPLE_RATE / 1000;
        const frames = Math.floor(left.length / step);
        const sums = new Float64Array(frames + 1);
        const fullSums = new Float64Array(frames + 1);
        const k = 1 - Math.exp(-2 * Math.PI * 120 / SAMPLE_RATE);

        let lowPass1 = 0;
        let lowPass2 = 0;

        for (let f = 0; f < frames; f++) {

            let energy = 0;
            let fullEnergy = 0;
            const stop = Math.floor((f + 1) * step);

            for (let i = Math.floor(f * step); i < stop; i++) {

                const sample = right ? (left[i] + right[i]) * 0.5 : left[i];

                lowPass1 += k * (sample - lowPass1);
                lowPass2 += k * (lowPass1 - lowPass2);
                energy += lowPass2 * lowPass2;
                fullEnergy += sample * sample;
            }

            sums[f + 1] = sums[f] + energy;
            fullSums[f + 1] = fullSums[f] + fullEnergy;
        }

        const low = new Float32Array(frames);
        const full = new Float32Array(frames);

        for (let f = 0; f < frames; f++) {

            const from = Math.max(0, f - 2);
            const to = Math.min(frames, f + 3);

            low[f] = Math.log(1e-9 + (sums[to] - sums[from]) / (to - from));

            const fullFrom = Math.max(0, f - 1);
            const fullTo = Math.min(frames, f + 2);

            full[f] = Math.log(1e-9 + (fullSums[fullTo] - fullSums[fullFrom]) / (fullTo - fullFrom));
        }

        return { low, full };
    };

    /**
     * Gets where (in slices) a beat's kick starts, as the low band's steepest rise near it, and how
     * loud the low band gets just after, or null if there's no clear rise (or only at the edge of
     * the search, where it may be on its way to one further off).  Where the whole band rises
     * steeply a little before that, at the kick's attack, that's where it starts: as it's heard.
     */
    const findKickOnset = (envelopes, beat) => {

        const envelope = envelopes.low;

        const centre = Math.round(toSeconds(beat) * 1000);

        let bestRise = -Infinity;
        let bestMs = 0;

        for (let ms = centre - KICK_SEARCH_MS; ms <= centre + KICK_SEARCH_MS; ms++) {

            if (ms < 2 || ms + 2 >= envelope.length) continue;

            const rise = envelope[ms + 2] - envelope[ms - 2];

            if (rise > bestRise) {

                bestRise = rise;
                bestMs = ms;
            }
        }

        if (bestRise < KICK_RISE || Math.abs(bestMs - centre) >= KICK_SEARCH_MS - 2) return null;

        let level = -Infinity;

        for (let ms = bestMs; ms < Math.min(envelope.length, bestMs + 15); ms++) level = Math.max(level, envelope[ms]);

        // The attack: the whole band's steepest rise from a little before the low band's to just after.
        const full = envelopes.full;
        let attackRise = -Infinity;
        let attackMs = bestMs;

        for (let ms = bestMs - KICK_ATTACK_MS; ms <= bestMs + 2; ms++) {

            if (ms < 1 || ms + 1 >= full.length) continue;

            const rise = full[ms + 1] - full[ms - 1];

            if (rise > attackRise) {

                attackRise = rise;
                attackMs = ms;
            }
        }

        const toSlices = (ms) => ms / 1000 * SAMPLE_RATE / SLICE_LENGTH;

        return { position: toSlices(bestMs), attack: attackRise >= KICK_ATTACK_RISE ? toSlices(attackMs) : null, level };
    };

    /**
     * Gets the beats with those not fitted to kicks (null in fitted) spaced evenly between the
     * fitted ones either side; before the first fitted one or after the last, moved as far as their
     * onsets are from them on the whole (or else as the nearest fitted one was), keeping their own
     * spacing, as carrying a beat length on for many beats would drift; or, with none fitted,
     * moved by the typical offset.
     */
    const fillUnfittedBeats = (beats, fitted, onsets, typicalOffset) => {

        const known = [];

        fitted.forEach((position, i) => { if (position !== null) known.push(i); });

        if (!known.length) return beats.map(beat => beat + typicalOffset);

        // How far a run of beats' onsets are from them on the whole, or null with too few onsets.
        const runOffset = (from, to) => {

            const differences = [];

            for (let i = from; i <= to; i++) if (onsets[i] !== null) differences.push(onsets[i] - beats[i]);

            return differences.length >= MIN_KICKS ? getMedian(differences) : null;
        };

        const first = known[0];
        const last = known[known.length - 1];
        const leadingOffset = runOffset(0, first - 1) ?? fitted[first] - beats[first];
        const trailingOffset = runOffset(last + 1, beats.length - 1) ?? fitted[last] - beats[last];

        const result = [...fitted];

        for (let i = 0; i < beats.length; i++) {

            if (result[i] !== null) continue;

            // The fitted beats either side: the last before and the first after.
            const after = known.findIndex(index => index > i);
            const before = after === -1 ? known.length - 1 : after - 1;

            if (after !== -1 && before >= 0) {

                const i0 = known[before];
                const i1 = known[after];

                result[i] = fitted[i0] + (fitted[i1] - fitted[i0]) * (i - i0) / (i1 - i0);
            }
            else {

                result[i] = beats[i] + (after === -1 ? trailingOffset : leadingOffset);
            }
        }

        return result;
    };

    /**
     * Moves the beats onto their kicks' onsets, to the millisecond rather than BeatMap's slice:
     * each to where a line through the onsets of the beats around it puts it, so that it keeps to
     * the tempo, and one beat's onset found a little out doesn't move it.  Where too few of those
     * beats have kicks, as in a breakdown, the beats are spaced evenly between the kicks either
     * side (or carried on from the kicks on one side, at their beat length), as the tempo carries
     * on through; and where there are no kicks at all, moved as far as the beats are on the whole.
     */
    /**
     * Gets how far before the low band's onsets (in slices, as a negative number) the kicks'
     * attacks are on the whole: the median of those found, if there are enough and they agree
     * (as they do for a kick, the same sound every beat, but not for bass notes or pads); and
     * otherwise 0.
     */
    const getAttackLead = (onsets) => {

        const leads = onsets.filter(onset => onset !== null && onset.attack !== null).map(onset => onset.attack - onset.position).sort((x, y) => x - y);

        if (leads.length < MIN_ATTACKS || leads.length < onsets.filter(onset => onset !== null).length / 2) return 0;

        const quartile = (q) => leads[Math.floor((leads.length - 1) * q)];
        const spread = quartile(0.75) - quartile(0.25);

        return spread <= MAX_ATTACK_SPREAD ? getMedian(leads) : 0;
    };

    /**
     * Gets how far (in slices) the kicks may be from the beats on the whole, beyond the close
     * search's reach, for beats early or late throughout: the distances, within KICK_WIDE_SEARCH_MS,
     * of the most of the low band's clear rises, give or take 3 milliseconds, the commonest first.
     * Every clear rise counts, not just the steepest, as a bass note between the kicks may rise
     * more steeply than they do.
     */
    const getKickShifts = (envelopes, beats) => {

        const envelope = envelopes.low;
        const rises = [];

        for (const beat of beats) {

            const centre = Math.round(toSeconds(beat) * 1000);
            const riseAt = (ms) => ms >= 2 && ms + 2 < envelope.length ? envelope[ms + 2] - envelope[ms - 2] : -Infinity;

            for (let ms = centre - KICK_WIDE_SEARCH_MS; ms <= centre + KICK_WIDE_SEARCH_MS; ms++) {

                const rise = riseAt(ms);

                if (rise < KICK_RISE) continue;

                // Only the steepest point of each rise, within 5 milliseconds.
                let isPeak = true;

                for (let d = 1; d <= 5 && isPeak; d++) if (riseAt(ms - d) > rise || riseAt(ms + d) >= rise) isPeak = false;

                if (!isPeak) continue;

                let level = -Infinity;

                for (let after = ms; after < Math.min(envelope.length, ms + 15); after++) level = Math.max(level, envelope[after]);

                rises.push({ offset: ms - centre, level });
            }
        }

        if (!rises.length) return [];

        // Only those about as loud as the track's typical kick, counted by the millisecond.
        const quietest = getMedian(rises.map(rise => rise.level)) - KICK_LEVEL_RANGE;
        const counts = new Array(2 * KICK_WIDE_SEARCH_MS + 1).fill(0);
        let total = 0;

        for (const rise of rises) {

            if (rise.level < quietest) continue;

            counts[rise.offset + KICK_WIDE_SEARCH_MS]++;
            total++;
        }

        const countAround = (offset) => {

            let count = 0;

            for (let d = -3; d <= 3; d++) count += counts[offset + d + KICK_WIDE_SEARCH_MS] || 0;

            return count;
        };

        const shifts = [];
        const ranked = [];

        for (let offset = -KICK_WIDE_SEARCH_MS; offset <= KICK_WIDE_SEARCH_MS; offset++) {

            if (Math.abs(offset) >= KICK_SEARCH_MS - 5) ranked.push({ offset, count: countAround(offset) });
        }

        ranked.sort((x, y) => y.count - x.count);

        for (const item of ranked) {

            if (shifts.length >= KICK_SHIFT_CANDIDATES || !item.count) break;

            if (shifts.every(offset => Math.abs(offset - item.offset) > 6)) shifts.push(item.offset);
        }

        return shifts.map(offset => offset / 1000 * SAMPLE_RATE / SLICE_LENGTH);
    };

    /**
     * Gets a value indicating whether a fit of the beats to kicks is better than another (see KICK_SHARPER).
     */
    const isBetterKickFit = (fit, other) => {

        const isClearlySharper = (x, y) => x.count >= y.count * KICK_SHARPER_COUNT && x.sharpness >= y.sharpness * KICK_SHARPER && x.thump >= y.thump;

        if (isClearlySharper(fit, other)) return true;
        if (isClearlySharper(other, fit)) return false;

        return fit.count > other.count;
    };

    /**
     * Gets the line through points (positions by beat index), leaving out those not within
     * STEADY_TOLERANCE of it, or null if too few are (STEADY_CLOSE_SHARE).
     */
    const getSteadyLine = (points) => {

        // Roughly, from points half of them apart, then from those close to that line.
        const half = points.length >> 1;
        let slope = getMedian(points.slice(half).map((point, i) => (point.y - points[i].y) / (point.x - points[i].x)));
        let value = getMedian(points.map(point => point.y - slope * point.x));

        for (let round = 0; round < 3; round++) {

            const close = points.filter(point => Math.abs(point.y - value - slope * point.x) <= STEADY_TOLERANCE);

            if (close.length < points.length * STEADY_CLOSE_SHARE) return null;

            const meanX = close.reduce((sum, point) => sum + point.x, 0) / close.length;
            const meanY = close.reduce((sum, point) => sum + point.y, 0) / close.length;
            const spreadX = close.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);

            slope = close.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0) / spreadX;
            value = meanY - slope * meanX;
        }

        return { at: (x) => value + slope * x };
    };

    /**
     * Gets two parts' points as one steady section, with the line through them all, or null if one line
     * doesn't do for both.
     */
    const joinSections = (points, laterPoints) => {

        const joined = [...points, ...laterPoints];
        const line = getSteadyLine(joined);
        const isOnLine = (part) => part.filter(point => Math.abs(point.y - line.at(point.x)) <= STEADY_TOLERANCE).length >= part.length * STEADY_CLOSE_SHARE;

        return line && isOnLine(points) && isOnLine(laterPoints) ? { points: joined, line } : null;
    };

    /**
     * Gets the parts of a track throughout each of which the tempo is the same (whatever it is), as their
     * points (the beats fitted to kicks) and the line through them.  A track may have one, as most
     * electronic music does; several, where its tempo changes; or none, where it's never steady.
     */
    const getSteadySections = (fitted) => {

        const points = [];

        fitted.forEach((position, i) => { if (position !== null) points.push({ x: i, y: position }); });

        const isClose = (line, point) => Math.abs(point.y - line.at(point.x)) <= STEADY_TOLERANCE;
        const sections = [];
        let start = 0;

        while (start + STEADY_SECTION_BEATS <= points.length) {

            let stop = start + STEADY_SECTION_BEATS;
            let line = getSteadyLine(points.slice(start, stop));

            if (!line) {

                start += STEADY_STEP_BEATS;
                continue;
            }

            // On for as long as the next beats are mostly on the line.
            while (stop < points.length) {

                const next = points.slice(stop, stop + STEADY_STEP_BEATS);

                if (next.filter(point => isClose(line, point)).length < next.length * MIN_CLOSE_SHARE) break;

                const longer = getSteadyLine(points.slice(start, stop + next.length));

                if (!longer) break;

                line = longer;
                stop += next.length;
            }

            // Without any at its ends that are well off its line, as where the tempo has just changed.
            const isFar = (point) => Math.abs(point.y - line.at(point.x)) > 2 * STEADY_TOLERANCE;
            let first = start;
            let end = stop;

            while (isFar(points[first])) first++;
            while (isFar(points[end - 1])) end--;

            const own = points.slice(first, end);

            // Part of the section before, if one line does for both: the kicks then carry on just where they would
            // have, so the tempo was the same between them, whatever the beats first found there.
            const last = sections[sections.length - 1];
            const joined = last && joinSections(last.points, own);

            if (joined) sections[sections.length - 1] = joined;
            else sections.push({ points: own, line });

            start = stop;
        }

        return sections;
    };

    // Gets a value indicating whether the beats from one index to another, as first found, are all roughly
    // where a line has them: if not, the tempo's different there.
    const areBeatsNear = (line, beats, from, to) => {

        for (let i = from; i <= to; i++) if (Math.abs(beats[i] - line.at(i)) > STEADY_BEATS_TOLERANCE) return false;

        return true;
    };

    /**
     * Gets the fitted beats with those of each steady section, and any not fitted within it, evenly spaced
     * on its line, which leaves out the little errors of the fits around each beat, and carries the beats
     * through breakdowns exactly.  The first and last sections go on to the track's start and end, over
     * beats not fitted, if those as first found are near the line too.
     */
    const straightenSteadySections = (fitted, beats) => {

        const result = [...fitted];

        for (const { points, line } of getSteadySections(fitted)) {

            let from = points[0].x;
            let to = points[points.length - 1].x;

            if (fitted.slice(0, from).every(position => position === null) && areBeatsNear(line, beats, 0, from)) from = 0;
            if (fitted.slice(to + 1).every(position => position === null) && areBeatsNear(line, beats, to, beats.length - 1)) to = beats.length - 1;

            for (let i = from; i <= to; i++) result[i] = line.at(i);
        }

        return result;
    };

    /**
     * Gets the beats' kicks (see fitKicks), and how far off they were looked for, or null if there are none.
     */
    const chooseKickFit = (a, envelopes) => {

        // The kicks where the beats are, or, if few are found there, a little further off where many
        // more are.
        const near = fitKicks(a, envelopes, 0);
        const nearCount = near?.count || 0;
        let best = near && { ...near, shift: 0 };

        if (nearCount < a.beats.length * KICK_NEAR_SHARE) {

            for (const shift of getKickShifts(envelopes, a.beats)) {

                const fit = fitKicks(a, envelopes, shift);
                const isEnough = fit && fit.count >= nearCount * KICK_SHIFT_MARGIN && fit.count >= a.beats.length * KICK_SHIFT_SHARE &&
                    fit.sharpness >= (near?.sharpness || 0) * KICK_SHIFT_SHARPNESS &&
                    (!near || fit.thump >= near.thump * (near.thump > 0 ? KICK_SHIFT_THUMP : 1));

                if (isEnough && (!best || isBetterKickFit(fit, best))) best = { ...fit, shift };
            }
        }

        return best;
    };

    /**
     * Gets the beats with the wrong number of them between two steady sections put right, or null if there
     * are none: where the kicks after a quiet part carry on just where those before it would have, at the
     * same tempo, but with more or fewer beats between them than were found, as when the beats found in
     * the quiet part ran fast or slow.  The positions are the kicks', or the beats' as found, which are
     * shift from the beats.
     */
    const getRecountedBeats = (a, envelopes, fit, positions, shift) => {

        const sections = getSteadySections(positions);

        for (let i = 0; i < sections.length - 1; i++) {

            for (let j = i + 1; j < sections.length; j++) {

                const { points, line } = sections[i];
                const last = points[points.length - 1].x;
                const first = sections[j].points[0].x;
                const beatLength = line.at(1) - line.at(0);
                const count = Math.round((sections[j].line.at(first) - line.at(last)) / beatLength);
                const extra = count - (first - last);

                if (!extra || count < 1) continue;

                // The kicks after them are where those before them would be, or nearly, at nearly the same tempo.
                const later = sections[j].line;
                const joined = joinSections(points, sections[j].points.map(point => ({ x: point.x + extra, y: point.y })));
                const isNearlySame = Math.abs((later.at(1) - later.at(0)) / beatLength - 1) <= SLIP_TEMPO_TOLERANCE &&
                    Math.abs((later.at(first) - line.at(last)) / beatLength - count) <= SLIP_TOLERANCE;

                if (!joined && !isNearlySame) continue;

                const step = (later.at(first) - line.at(last)) / count;
                const between = Array.from({ length: count - 1 }, (_, k) => (joined ? joined.line.at(last + 1 + k) : line.at(last) + step * (k + 1)) - shift);
                const beats = [...a.beats.slice(0, last + 1), ...between, ...a.beats.slice(first)];

                // Not if clearly fewer are then on kicks: the tempo did change between them.
                if ((chooseKickFit({ beats }, envelopes)?.count || 0) >= fit.count * RECOUNT_KICK_SHARE) return beats;
            }
        }

        return null;
    };

    /**
     * Carries a steady tempo through the quiet parts of a track (see getRecountedBeats).  It's done before
     * the downbeats and phrases are found, as they go by the number of beats.
     */
    const recountBeats = (a, envelopes) => {

        for (let round = 0; round < MAX_RECOUNTS; round++) {

            const fit = chooseKickFit(a, envelopes);
            const beats = fit && (getRecountedBeats(a, envelopes, fit, fit.fitted, fit.shift) || getRecountedBeats(a, envelopes, fit, a.beats, 0));

            if (!beats) return;

            const extra = beats.length - a.beats.length;

            a.beats = beats;
            a.beatyBits = beatyBitsFromBeats(a);
            generateExtendedBeats(a);

            a.warnings.push(Math.abs(extra) + " beat" + (Math.abs(extra) === 1 ? "" : "s") + (extra > 0 ? " added" : " removed") + " in a quiet part, to keep the tempo steady");
        }
    };

    // The positions halfway from each beat to the next.
    const getHalfway = (beats) => {

        const last = beats.length - 1;

        return beats.map((beat, i) => i < last ? (beat + beats[i + 1]) / 2 : beat + (beat - beats[i - 1]) / 2);
    };

    /**
     * Gets the number of places where the kicks are clear, on the beats and half a beat from them.  What's
     * on the beats over a whole track doesn't tell them apart, as an off-beat bass line may have more
     * of a thump than the kicks it plays with.
     */
    const countClearKicks = (beats, envelopes) => {

        const reach = Math.round(KICK_WIDE_SEARCH_MS / 1000 * SAMPLE_RATE / SLICE_LENGTH);

        // The most thump there is around the positions, as the beats may be a little early or late, and the
        // sharpest the attacks are.
        const measure = (positions) => {

            const result = { thump: -Infinity, sharpness: 0 };

            for (let shift = -reach; shift <= reach; shift++) {

                const shifted = positions.map(position => position + shift);

                result.thump = Math.max(result.thump, getThump(envelopes, shifted));
                result.sharpness = Math.max(result.sharpness, getAttackSharpness(envelopes, shifted));
            }

            return result;
        };

        const halfway = getHalfway(beats);
        const counts = { onBeat: 0, offBeat: 0 };
        const isClear = (x, y) => x.thump >= CLEAR_KICK_THUMP && x.thump >= y.thump * CLEAR_KICK_MARGIN && x.sharpness >= y.sharpness;

        for (let i = 0; i + CLEAR_KICK_BEATS <= beats.length; i += CLEAR_KICK_BEATS) {

            const onBeat = measure(beats.slice(i, i + CLEAR_KICK_BEATS));
            const offBeat = measure(halfway.slice(i, i + CLEAR_KICK_BEATS));

            if (isClear(onBeat, offBeat)) counts.onBeat++;
            else if (isClear(offBeat, onBeat)) counts.offBeat++;
        }

        return counts;
    };

    /**
     * Gets the beats without a slip of half a beat, or null if there's none: where they have the same tempo
     * before and after a few beats at another, but so many beats and a half apart, as when the beats
     * found went from the kicks to the off-beats.  Those after it are moved half a beat later.
     */
    const getBeatsWithoutSlip = (beats, envelopes) => {

        const sections = getSteadySections(beats);

        for (let i = 0; i < sections.length - 1; i++) {

            for (let j = i + 1; j < sections.length; j++) {

                const { points, line } = sections[i];
                const later = sections[j];
                const last = points[points.length - 1].x;
                const first = later.points[0].x;

                if (first - last > MAX_SLIP_BEATS) break;

                const beatLength = line.at(1) - line.at(0);
                const laterBeatLength = later.line.at(1) - later.line.at(0);
                const distance = (later.line.at(first) - line.at(last)) / beatLength;
                const count = Math.floor(distance) + 1;

                if (Math.abs(laterBeatLength / beatLength - 1) > SLIP_TEMPO_TOLERANCE || Math.abs(distance - count + 0.5) > SLIP_TOLERANCE) continue;

                // Not if the kicks are clear on the beats both before and after, or on neither: they did move.
                const before = countClearKicks(beats.slice(points[0].x, last + 1), envelopes);
                const after = countClearKicks(beats.slice(first, later.points[later.points.length - 1].x + 1), envelopes);

                if (Math.max(before.onBeat + after.offBeat, before.offBeat + after.onBeat) < Math.max(before.onBeat + after.onBeat, before.offBeat + after.offBeat)) continue;

                const moved = getHalfway(beats.slice(first));
                const step = (moved[0] - beats[last]) / count;
                const between = Array.from({ length: count - 1 }, (_, k) => beats[last] + step * (k + 1));

                return [...beats.slice(0, last + 1), ...between, ...moved];
            }
        }

        return null;
    };

    /**
     * Moves the beats that are on the off-beats onto the kicks: those after a slip of half a beat, and then
     * all of them, if the kicks are clear half a beat from them.  It's done before the downbeats and
     * phrases are found, as those go by what's on each beat.
     */
    const moveOffBeatsOntoKicks = (a, envelopes) => {

        let beats = a.beats;

        for (let round = 0; round < MAX_RECOUNTS; round++) {

            const withoutSlip = getBeatsWithoutSlip(beats, envelopes);

            if (!withoutSlip) break;

            beats = withoutSlip;
            a.warnings.push("The beats slipped half a beat, and were put back");
        }

        const { onBeat, offBeat } = countClearKicks(beats, envelopes);
        if (offBeat >= MIN_CLEAR_KICKS && offBeat >= onBeat * OFF_BEAT_MARGIN) {

            beats = getHalfway(beats);
            a.warnings.push("Moved half a beat, from the off-beats onto the kicks");
        }

        if (beats === a.beats) return;

        // The last may now be beyond the end of the track.
        if (toSeconds(beats[beats.length - 1]) * 1000 >= envelopes.low.length) beats = beats.slice(0, -1);

        a.beats = beats;
        a.beatyBits = beatyBitsFromBeats(a);
        generateExtendedBeats(a);
    };

    /**
     * Gets how sharp the attacks are (see getAttackSharpness) at each position with them all moved by each
     * number of milliseconds up to MAX_CARRY_SHIFT_MS either way, as a list of { shift, rises }, the shift in slices.
     */
    const getShiftedAttacks = (envelopes, positions) => {

        const attacks = [];

        for (let ms = -MAX_CARRY_SHIFT_MS; ms <= MAX_CARRY_SHIFT_MS; ms++) {

            const shift = ms / 1000 * SAMPLE_RATE / SLICE_LENGTH;

            attacks.push({ shift, rises: positions.map(position => getAttackSharpness(envelopes, [position + shift], CARRY_ATTACK_MS)) });
        }

        return attacks;
    };

    /**
     * Gets the beats with the tempo of the track's longest steady section carried to those before or after it,
     * where the attacks are clearly at that tempo rather than on those beats: as in an intro whose loose bass
     * line was taken for the kicks, though the rest of it keeps to the tempo.  They may be a little earlier or
     * later than the section's own would be, as where the track was edited between them.
     */
    const carrySteadyTempo = (beats, envelopes) => {

        const sections = getSteadySections(beats);

        if (!sections.length) return beats;

        const { points, line } = sections.reduce((longest, section) => section.points.length > longest.points.length ? section : longest);

        if (points.length < MIN_CARRIED_FROM_BEATS) return beats;

        const result = [...beats];

        for (const [start, stop] of [[0, points[0].x], [points[points.length - 1].x + 1, beats.length]]) {

            if (stop - start < MIN_CARRIED_BEATS) continue;

            const own = beats.slice(start, stop);
            const onLine = own.map((_, i) => line.at(start + i));
            const ownAttacks = getShiftedAttacks(envelopes, own);
            const lineAttacks = getShiftedAttacks(envelopes, onLine);
            const ownRises = ownAttacks[MAX_CARRY_SHIFT_MS].rises;

            // The run of beats that gains the most, however far the line's moved for it.
            let best = null;

            for (const { shift, rises } of lineAttacks) {

                let gain = 0;
                let from = 0;

                for (let i = 0; i < own.length; i++) {

                    if (gain <= 0) {

                        gain = 0;
                        from = i;
                    }

                    gain = Math.abs(onLine[i] + shift - own[i]) > STEADY_BEATS_TOLERANCE ? 0 : gain + rises[i] - ownRises[i];

                    if (gain > (best?.gain || 0)) best = { gain, from, to: i + 1 };
                }
            }

            if (!best) continue;

            // On to the start or end of the track, if only a few beats are left.
            const isNear = (i) => Math.abs(onLine[i] - own[i]) <= STEADY_BEATS_TOLERANCE;
            let { from, to } = best;

            while (start === 0 && from > 0 && best.from < MIN_CARRIED_BEATS && isNear(from - 1)) from--;
            while (stop === beats.length && to < own.length && own.length - best.to < MIN_CARRIED_BEATS && isNear(to)) to++;

            // Measured against the beats as they are, but all moved to where they're best too: only beats that
            // don't keep to the attacks are to be moved, not those that are all a little early or late.
            const getTotal = ({ rises }) => rises.slice(from, to).reduce((sum, rise) => sum + rise, 0);
            const lineMost = Math.max(...lineAttacks.map(getTotal));
            const ownMost = Math.max(...ownAttacks.map(getTotal));

            // In the middle of the shifts that are about as good, as each is for a few milliseconds.
            const good = lineAttacks.filter(attacks => getTotal(attacks) >= lineMost * 0.97);
            const { shift, rises } = good[good.length >> 1];
            const attackCount = rises.slice(from, to).filter(rise => rise >= KICK_ATTACK_RISE).length;

            if (to - from < MIN_CARRIED_BEATS || attackCount < (to - from) * MIN_CARRIED_ATTACK_SHARE || lineMost < ownMost * CARRIED_SHARPER) continue;

            for (let i = from; i < to; i++) result[start + i] = Math.max(0, onLine[i] + shift);
        }

        return result;
    };

    /**
     * Gets the beats moved onto their kicks, where they have them, with the others spaced evenly between.
     */
    const getBeatsOnKicks = (a, envelopes) => {

        const best = chooseKickFit(a, envelopes);

        if (!best) return a.beats;

        return carrySteadyTempo(fillUnfittedBeats(a.beats, straightenSteadySections(best.fitted, a.beats), best.onsets, best.typicalOffset), envelopes);
    };

    /**
     * Moves the beats onto their kicks (see getBeatsOnKicks).
     */
    const nudgeBeatsOntoKicks = (a, envelopes) => {

        a.beats = getBeatsOnKicks(a, envelopes);
        a.beatyBits = beatyBitsFromBeats(a);
        generateExtendedBeats(a);
    };

    /**
     * Gets how sharply the whole band rises at the positions, on the whole: the mean of its log
     * energy's steepest rise over 2 milliseconds within reach (4, if left out) milliseconds of each.
     */
    const getAttackSharpness = (envelopes, positions, reach = 4) => {

        const full = envelopes.full;
        let total = 0;

        for (const position of positions) {

            const centre = Math.round(toSeconds(position) * 1000);
            let steepest = 0;

            for (let ms = Math.max(1, centre - reach); ms <= Math.min(full.length - 2, centre + reach); ms++) steepest = Math.max(steepest, full[ms + 1] - full[ms - 1]);

            total += steepest;
        }

        return total / positions.length;
    };

    /**
     * Gets how much louder the low band is just after the positions than just before them, on the whole, as
     * it is where kicks start: the mean difference of its log energy.
     */
    const getThump = (envelopes, positions) => {

        const low = envelopes.low;
        const levelOver = (from, to) => {

            let sum = 0;

            for (let ms = from; ms < to; ms++) sum += low[Math.max(0, Math.min(low.length - 1, ms))];

            return sum / (to - from);
        };

        let total = 0;

        for (const position of positions) {

            const centre = Math.round(toSeconds(position) * 1000);

            total += levelOver(centre + 8, centre + 50) - levelOver(centre - 25, centre - 2);
        }

        return total / positions.length;
    };

    /**
     * Gets the value at x = 0 of the line most of the points (onsets by beat) are close to, or null if
     * there are too few, or they're not mostly close to one.  Those far from it (another sound, not the
     * kick) are left out, rather than have even one of them pull the line off the rest.
     */
    const getSteadyValue = (points) => {

        if (points.length < MIN_KICKS) return null;

        // The line through the medians, which up to a quarter or so of strays don't move.
        const slopes = [];

        for (let i = 0; i < points.length; i++) {

            for (let j = i + 1; j < points.length; j++) slopes.push((points[j].y - points[i].y) / (points[j].x - points[i].x));
        }

        const roughSlope = getMedian(slopes);
        const roughValue = getMedian(points.map(point => point.y - roughSlope * point.x));
        const close = points.filter(point => Math.abs(point.y - roughValue - roughSlope * point.x) <= MAX_KICK_SCATTER);

        if (close.length < MIN_KICKS || close.length < points.length * MIN_CLOSE_SHARE) return null;

        // The best line through those close to it.
        const meanX = close.reduce((sum, point) => sum + point.x, 0) / close.length;
        const meanY = close.reduce((sum, point) => sum + point.y, 0) / close.length;
        const spreadX = close.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);
        const slope = close.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0) / spreadX;

        return meanY - slope * meanX;
    };

    /**
     * Gets the beats' kicks, looked for closely around where the beats are moved by shift (in
     * slices), and where each beat would be on the line through those around it, if they keep close
     * to it (or null); with how many beats that is, how far the kicks are from them on the whole, and
     * how sharp the attacks are there; or null if there are none.
     */
    const fitKicks = (a, envelopes, shift) => {

        const found = a.beats.map(beat => findKickOnset(envelopes, beat + shift));
        const levels = found.filter(onset => onset !== null).map(onset => onset.level);

        if (!levels.length) return null;

        // Only those about as loud as the track's typical kick.
        const quietest = getMedian(levels) - KICK_LEVEL_RANGE;
        const loud = found.map(onset => onset !== null && onset.level >= quietest ? onset : null);
        const lead = getAttackLead(loud);

        // Each kick's own attack where the attacks agree, as how far they are before the low band's onsets
        // may differ between parts of the track, such as those with and without a bass line.
        const onsets = loud.map(onset => onset === null ? null : (lead && onset.attack) || onset.position + lead);
        const differences = a.beats.map((beat, i) => onsets[i] === null ? null : onsets[i] - beat).filter(difference => difference !== null);

        if (!differences.length) return null;

        const typicalOffset = getMedian(differences);

        const fitted = a.beats.map((beat, i) => {

            const points = [];

            for (let j = Math.max(0, i - KICK_FIT_BEATS); j <= Math.min(a.beats.length - 1, i + KICK_FIT_BEATS); j++) {

                if (onsets[j] !== null) points.push({ x: j - i, y: onsets[j] });
            }

            return getSteadyValue(points);
        });

        const positions = fitted.map((position, i) => position ?? a.beats[i] + typicalOffset);

        return { onsets, fitted, typicalOffset, count: fitted.filter(position => position !== null).length, sharpness: getAttackSharpness(envelopes, positions), thump: getThump(envelopes, positions) };
    };

    // ---------------------------------------------------------------------------------------
    // The waveform overview (not in BeatMap)
    // ---------------------------------------------------------------------------------------

    /**
     * Gets the waveform overview: OVERVIEW_RATE columns a second, each with its peak amplitude and
     * the share of its magnitude that's low, mid and high frequency (for colouring), 0 to 255.
     */
    const buildOverview = (left, right, magnitudes) => {

        const columnLength = SAMPLE_RATE / OVERVIEW_RATE;
        const columnCount = Math.ceil(left.length / columnLength);
        const overview = new Uint8Array(columnCount * 4);
        const peaks = new Float32Array(columnCount);
        const numSlices = Math.floor(magnitudes.length / NUM_FREQS);

        let maxPeak = 0;

        for (let c = 0; c < columnCount; c++) {

            const start = Math.floor(c * columnLength);
            const stop = Math.min(left.length, Math.floor((c + 1) * columnLength));
            let peak = 0;

            for (let i = start; i < stop; i++) {

                const value = Math.abs(right ? (left[i] + right[i]) / 2 : left[i]);

                if (value > peak) peak = value;
            }

            peaks[c] = peak;
            maxPeak = Math.max(maxPeak, peak);
        }

        for (let c = 0; c < columnCount; c++) {

            const s = Math.min(numSlices - 1, Math.floor(c * columnLength / SLICE_LENGTH));
            let low = 0;
            let mid = 0;
            let high = 0;

            if (s >= 0) {

                for (let f = 1; f < NUM_FREQS; f++) {

                    const value = magnitudes[s * NUM_FREQS + f];

                    if (f < VLF_FREQ) low += value;
                    else if (f < LF_FREQ) mid += value;
                    else high += value * 2;
                }
            }

            const total = low + mid + high || 1;

            overview[c * 4] = Math.round(255 * Math.sqrt(peaks[c] / (maxPeak || 1)));
            overview[c * 4 + 1] = Math.round(255 * low / total);
            overview[c * 4 + 2] = Math.round(255 * mid / total);
            overview[c * 4 + 3] = Math.round(255 * high / total);
        }

        return overview;
    };

    // ---------------------------------------------------------------------------------------
    // The whole analysis
    // ---------------------------------------------------------------------------------------

    const toSeconds = (slices) => slices * SLICE_LENGTH / SAMPLE_RATE;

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
        const magnitudes = getMagnitudes(left, right, progress, highs);
        const fft = buildFftData(magnitudes);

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
            warnings: [],
            failure: null,
            overviewRate: OVERVIEW_RATE,
            overview: buildOverview(left, right, magnitudes)
        };

        let sliceMagsMax = 0;

        for (let i = 0; i < fft.sliceMags.length; i++) sliceMagsMax = Math.max(sliceMagsMax, fft.sliceMags[i]);

        let vlfMax = 0;

        for (let i = 0; i < fft.vlfScores.length; i++) vlfMax = Math.max(vlfMax, fft.vlfScores[i]);

        const a = {
            fft,
            trackLength: fft.trackLength,
            sliceMagsMax,
            highs,
            beatyBitThreshold: Math.max(vlfMax / 2, 12),
            warnings: result.warnings
        };

        try {

            if (fft.trackLength < getBeatLength(MIN_BPM) * MIX_BEATS * 2) throw new AnalysisFailure("Too short");

            determineInitialBpm(a, options.tagBpm || null);
            progress(0.45);

            determineBeatPositions(a);

            const envelopes = getKickEnvelopes(left, right);

            moveOffBeatsOntoKicks(a, envelopes);
            recountBeats(a, envelopes);
            chooseGrid(a, left, right, envelopes);
            nudgeBeatsOntoKicks(a, envelopes);
            progress(0.8);

            result.beats = a.beats.map(beat => round(Math.max(0, toSeconds(beat)), 4));
            result.bpm = round(getBpm(getMedian(getDifferences(a.beats))), 4);

            // As a list only if they're not simply every fourth beat (see continua-downbeats.js).
            result.firstDownbeat = a.downbeats[0] % 4;
            if (a.downbeats.some((index, i) => index !== a.downbeats[0] + i * 4)) result.downbeats = a.downbeats;

            result.phraseStarts = a.phrases.phraseStarts;
            result.eightBarStarts = a.phrases.eightBarStarts;

            determineLeftPhrase(a);
            determineRightPhrase(a);

            const toMixPoint = (phrase) => ({
                beatIndex: phrase.startIndex,
                time: round(toSeconds(phrase.startPos), 4),
                beats: phrase.stopIndex - phrase.startIndex,
                bpm: round(getBpm(phrase.beatLength), 4),
                firstHalfMelodyScore: phrase.firstHalfMelodyScore,
                secondHalfMelodyScore: phrase.secondHalfMelodyScore
            });

            result.mixIn = toMixPoint(a.leftPhrase);
            result.mixOut = toMixPoint(a.rightPhrase);

            // The mix-out's BPM is that of its phrase: BeatMap mixes at the phrases' own beat
            // lengths, fitted to their beats to 0.001 of a slice.
            result.bpm = result.mixOut.bpm || result.bpm;
        }
        catch (error) {

            if (!(error instanceof AnalysisFailure)) throw error;

            result.failure = error.message;

            if (a.beats && a.beats.length && !result.beats.length) {

                result.beats = a.beats.map(beat => round(Math.max(0, toSeconds(beat)), 4));
                result.bpm = round(getBpm(getMedian(getDifferences(a.beats))), 4);
            }
        }

        progress(1);

        return result;
    };

    /**
     * Moves an analysis's downbeats by a number of beats, as when it's been corrected by hand:
     * the first downbeat, the phrase starts and the mix points.
     */
    const shiftDownbeats = (analysis, beats) => {

        const count = analysis.beats.length;
        const shift = (index) => index + beats;

        analysis.firstDownbeat = ((analysis.firstDownbeat + beats) % 4 + 4) % 4;
        analysis.phraseStarts = analysis.phraseStarts.map(shift).filter(index => index >= 0 && index < count);
        analysis.eightBarStarts = (analysis.eightBarStarts || []).map(shift).filter(index => index >= 0 && index < count);

        for (const key of ["mixIn", "mixOut"]) {

            const point = analysis[key];

            if (point) {

                point.beatIndex = Math.max(0, Math.min(count - 1, point.beatIndex + beats));
                point.time = analysis.beats[point.beatIndex];
            }
        }

        return analysis;
    };

    root.ContinuaAnalysis = {
        VERSION,
        SAMPLE_RATE,
        analyse,
        shiftDownbeats
    };

})(typeof self !== "undefined" ? self : this);
