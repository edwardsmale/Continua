/**
 * Arithmetic for the analysis: BeatMap's extension methods, and conversions between beats per
 * minute, slices and seconds.
 */
Continua.AnalysisNumbers = (() => {

    "use strict";

    const { SAMPLE_RATE, SLICE_LENGTH } = Continua.AnalysisConstants;

    // C#'s (int)(0.5 + num): rounds half up, but truncates towards zero.
    const toInt = (num) => Math.trunc(0.5 + num);

    const getBeatLength = (bpm) => 60 * SAMPLE_RATE / SLICE_LENGTH / bpm;
    const getBpm = (beatLength) => 60 * SAMPLE_RATE / SLICE_LENGTH / beatLength;

    const getMax = (values, start, length) => {

        let max = -Number.MAX_VALUE;
        let stop = start + length;

        start = Math.max(start, 0);
        stop = Math.min(stop, values.length);

        for (let i = Math.trunc(start); i < Math.trunc(stop); i++) {
            max = Math.max(max, values[i]);
        }

        return max;
    };

    /**
     * Gets the smallest of some values, from an array or any other iterable, or Infinity if there
     * are none.  Unlike Math.min(...values), it's fast for a long list, and can't overflow the
     * stack.
     */
    const minOf = (values) => {

        let min = Infinity;

        for (const value of values) {
            min = Math.min(min, value);
        }

        return min;
    };

    /**
     * Gets the largest of some values, or -Infinity if there are none (see minOf).
     */
    const maxOf = (values) => {

        let max = -Infinity;

        for (const value of values) {
            max = Math.max(max, value);
        }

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

        for (let i = start; i < stop; i++) {
            sum += values[i];
        }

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

        for (let i = 1; i < values.length; i++) {
            differences.push(values[i] - values[i - 1]);
        }

        return differences;
    };

    const round = (value, places) => {

        const factor = Math.pow(10, places);

        return Math.round(value * factor) / factor;
    };

    const mod = (value, divisor) => ((value % divisor) + divisor) % divisor;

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

    const toSeconds = (slices) => slices * SLICE_LENGTH / SAMPLE_RATE;

    return {
        toInt,
        getBeatLength,
        getBpm,
        getMax,
        minOf,
        maxOf,
        getMaxIndex,
        getAverage,
        getMedian,
        getDifferences,
        round,
        mod,
        entryWithMaxValue,
        toSeconds
    };
})();
