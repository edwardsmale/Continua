/**
 * The audio the player plays through: everything is scheduled on its clock.
 */
Continua.PlayerAudio = (() => {

    "use strict";

    const SAMPLE_RATE = 44100;

    const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: "playback" });

    const master = context.createGain();
    const limiter = context.createDynamicsCompressor();

    // A gentle limiter, as two tracks at once can be louder than one.
    limiter.threshold.value = -3;
    limiter.knee.value = 3;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;

    master.connect(limiter);
    limiter.connect(context.destination);

    const now = () => context.currentTime;

    return {
        SAMPLE_RATE,
        context,
        master,
        limiter,
        now
    };
})();
