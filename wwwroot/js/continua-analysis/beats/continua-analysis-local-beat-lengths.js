/**
 * The beat length around each beat, as a track's tempo may change.
 */
Continua.AnalysisLocalBeatLengths = (() => {

    "use strict";

    const { getDifferences, getMedian, maxOf, minOf } = Continua.AnalysisNumbers;

    /**
     * Sets the beat length at each beat: the median gap between the beats within about four
     * beats of it, leaving out any more than 2 slices from the median of them all.  Kept sorted
     * by position, for finding the nearest.
     */
    const determineBeatLengths = (a) => {

        const beats = Continua.AnalysisBeatyBits.flatten(a.beatyBits);
        const window = a.initialBeatLength * 4.25;
        const entries = [];

        let from = 0;

        for (let i = 0; i < beats.length; i++) {

            const pos = beats[i];

            while (from < beats.length && beats[from] < pos - window) {
                from++;
            }

            const near = [];

            for (let j = from; j < beats.length && beats[j] < pos + window; j++) {
                near.push(beats[j]);
            }

            entries.push([pos, getMedian(getDifferences(near))]);
        }

        const median = getMedian(entries.map(entry => entry[1]));
        const kept = entries.filter(entry => Math.abs(entry[1] - median) < 2);

        kept.sort((x, y) => x[0] - y[0]);

        a.posBeatLengthPositions = Float64Array.from(kept.map(entry => entry[0]));
        a.posBeatLengthValues = Float64Array.from(kept.map(entry => entry[1]));
        a.minBeatLength = minOf(a.posBeatLengthValues);
        a.maxBeatLength = maxOf(a.posBeatLengthValues);
        a.roughBeatLength = getMedian(a.posBeatLengthValues);

        if (kept.length === 0) throw Continua.AnalysisFailure.create("No steady beat found");
    };

    // The beat length at the beat nearest the position.
    const beatLengthAt = (a, pos) => {

        const positions = a.posBeatLengthPositions;
        let low = 0;
        let high = positions.length - 1;

        while (low < high) {

            const middle = (low + high) >> 1;

            if (positions[middle] < pos) {
                low = middle + 1;
            }
            else {
                high = middle;
            }
        }

        if (low > 0 && Math.abs(positions[low - 1] - pos) <= Math.abs(positions[low] - pos)) low--;

        return a.posBeatLengthValues[low];
    };

    return { determineBeatLengths, beatLengthAt };
})();
