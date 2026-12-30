/**
 * The beat lengths worth trying: only those that move a beat within 256 of the start to a different
 * slice.
 */
Continua.AnalysisBeatLengths = (() => {

    "use strict";

    const { getBeatLength, round } = Continua.AnalysisNumbers;
    const { MAX_BPM, MIN_BPM } = Continua.AnalysisConstants;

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

            if (lengths[middle] < startBeatLength) {
                low = middle + 1;
            }
            else {
                high = middle - 1;
            }
        }

        return Math.max(0, low - 1);
    };

    return { get, getStartIndex };
})();
