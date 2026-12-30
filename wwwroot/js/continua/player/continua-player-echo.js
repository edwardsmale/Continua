/**
 * Schedules the echo transition, with its sweep of noise.
 */
Continua.PlayerEcho = (() => {

    "use strict";

    const { context, master, now, SAMPLE_RATE } = Continua.PlayerAudio;

    /**
     * A rising sweep of filtered noise, ending at the given time.
     */
    const scheduleSweep = (end, length) => {

        const noise = context.createBuffer(1, Math.ceil(SAMPLE_RATE * length), SAMPLE_RATE);
        const data = noise.getChannelData(0);

        for (let i = 0; i < data.length; i++) {
            data[i] = Math.random() * 2 - 1;
        }

        const source = context.createBufferSource();
        const filter = context.createBiquadFilter();
        const gain = context.createGain();

        source.buffer = noise;
        filter.type = "bandpass";
        filter.Q.value = 4;
        filter.frequency.setValueAtTime(300, end - length);
        filter.frequency.exponentialRampToValueAtTime(8000, end);
        gain.gain.setValueAtTime(0.0001, end - length);
        gain.gain.exponentialRampToValueAtTime(0.25, end);
        gain.gain.linearRampToValueAtTime(0, end + 0.3);

        source.connect(filter);
        filter.connect(gain);
        gain.connect(master);
        source.start(end - length);
        source.stop(end + 0.35);
    };

    const scheduleEcho = (outgoing, deck, transition, at) => {

        const tempo = outgoing.tempoAt(at) || 120;
        const beatLength = 60 / tempo;

        // The echo: the last beat before the cut, fed into a delay of a beat, which feeds back
        // through a filter that darkens each repeat.
        const send = context.createGain();
        const delay = context.createDelay(4);
        const feedback = context.createGain();
        const tone = context.createBiquadFilter();
        const output = context.createGain();

        delay.delayTime.value = beatLength;
        feedback.gain.value = 0.55;
        tone.type = "lowpass";
        tone.frequency.value = 2500;
        output.gain.value = 0.9;

        outgoing.fader.connect(send);
        send.connect(delay);
        delay.connect(tone);
        tone.connect(feedback);
        feedback.connect(delay);
        tone.connect(output);
        output.connect(master);

        send.gain.setValueAtTime(0, 0);
        send.gain.setValueAtTime(1, at - beatLength);
        send.gain.setValueAtTime(0, at);

        outgoing.gain.gain.setValueAtTime(1, at);
        outgoing.gain.gain.linearRampToValueAtTime(0, at + 0.02);
        outgoing.stop(at + 0.05);

        scheduleSweep(at, Math.min(4 * beatLength, 3));

        const start = at + 2 * beatLength;

        deck.gain.gain.setValueAtTime(0, 0);
        deck.gain.gain.setValueAtTime(0, start);
        deck.gain.gain.linearRampToValueAtTime(1, start + 0.05);
        deck.start(start, transition.offset, 1);

        // The echo is let go once it has died away.
        setTimeout(() => { output.disconnect(); send.disconnect(); }, (start - now() + 10) * 1000);

        transition.end = start;
    };

    return { scheduleEcho };
})();
