/**
 * The sound of each beat, and how much it changes from one part of the track to the next.
 */
Continua.AnalysisSounds = (() => {

    "use strict";

    const { NUM_FREQS } = Continua.AnalysisConstants;
    const { getMedian, toInt } = Continua.AnalysisNumbers;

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

                    for (let f = SOUND_BANDS[band]; f < SOUND_BANDS[band + 1]; f++) {
                        bands[band] += magnitudes[s * NUM_FREQS + f];
                    }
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

    /**
     * Gets how much louder and fuller the width beats from a beat are than the width beats before
     * it, less than 0 if they're less so, or 0 where there aren't enough beats.
     */
    const getLift = (sounds, index, width) => {

        if (index - width < 0 || index + width > sounds.length) return 0;

        let lift = 0;

        for (let j = 0; j < width; j++) {

            for (let band = 0; band < sounds[0].length; band++) {
                lift += sounds[index + j][band] - sounds[index - width + j][band];
            }
        }

        return lift / width / sounds[0].length;
    };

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

            for (let other = index - reach; other <= index + reach; other++) {
                if (changes[other] > change) return 0;
            }

            return Math.min(SECTION_CHANGE_LIMIT, Math.sqrt(change / typical - 1));
        });

        return peaks.map((peak, index) => Math.max(
            peak,
            SECTION_CHANGE_SPREAD * Math.max(peaks[index - 1] || 0, peaks[index + 1] || 0)));
    };

    return {
        SECTION_WIDTHS,
        getBeatSounds,
        getSoundChange,
        getLift,
        getSectionChanges
    };
})();
