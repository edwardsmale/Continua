/**
 * The constants the parts of the analysis share.
 */
Continua.AnalysisConstants = (() => {

    "use strict";

    // Bumped whenever the analysis changes what it finds, so that stored analyses are redone.
    const VERSION = 18;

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

    // The beats in a phrase, 4 bars, unless a track's phrases are of another length throughout (see
    // Continua.AnalysisPhraseLengths).
    const PHRASE_BEATS = 16;

    return {
        VERSION,
        SAMPLE_RATE,
        SLICE_LENGTH,
        VLF_FREQ,
        LF_FREQ,
        NUM_FREQS,
        MIX_BEATS,
        MIN_BPM,
        MAX_BPM,
        OVERVIEW_RATE,
        PHRASE_BEATS
    };
})();
