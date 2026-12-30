/**
 * Plans the transition to the next track: which kind, and when.
 */
Continua.PlayerPlanning = (() => {

    "use strict";

    const { now } = Continua.PlayerAudio;
    const { matchRate } = Continua.PlayerTempo;

    const State = Continua.PlayerState;

    let lastFallback = "brake";

    // Gets where a track's music starts, from its waveform, as some start with silence.
    const musicStart = (analysis) => {

        if (!analysis?.overview) return 0;

        const overview = analysis.overview;

        for (let c = 0; c < overview.length / 4; c++) {

            if (overview[c * 4] > 24) return Math.max(0, c / analysis.overviewRate - 0.05);
        }

        return 0;
    };

    // The times (seconds into the track) of a deck's downbeats and phrase starts.
    const downbeatTimes = (analysis) => Continua.Downbeats.getTimes(analysis);
    const phraseTimes = (analysis) => analysis.phraseStarts.map(index => analysis.beats[index])
        .filter(time => time !== undefined);

    // The deck's next downbeat (or phrase start) at least `lead` seconds from now.
    const nextBeatAfter = (deck, times, lead) => {

        const from = deck.positionAt(now() + lead);

        return times.find(time => time >= from && deck.timeAtPosition(time) >= now() + lead) ??
            null;
    };

    /**
     * Plans a beatmix from around the deck's mix-out (or, for asap, from its next phrase start)
     * into the track, or returns null if the two can't be mixed.
     */
    const planBeatmix = (deck, trackId, incomingAnalysis, asap) => {

        const outgoing = deck.analysis;

        if (!outgoing?.beats?.length || !outgoing.mixOut || !incomingAnalysis?.mixIn) return null;

        const lastBeat = outgoing.beats[outgoing.beats.length - 1];
        const matchAt = (at) => {

            const tempo = deck.tempoAt(at) || outgoing.mixOut.bpm * deck.rateAt(at);
            const match = matchRate(tempo, incomingAnalysis.mixIn.bpm || incomingAnalysis.bpm);

            return match && { tempo, ...match };
        };

        let at;
        let match;
        let span;
        let style = { style: "blend" };

        if (asap) {

            // The next phrase start with at least 16 beats of A left after it, within 40
            // seconds, or else the next downbeat.
            const beatLength = 60 / (outgoing.mixOut.bpm || outgoing.bpm);

            let position = phraseTimes(outgoing).find(time =>
                deck.timeAtPosition(time) >= now() + 2.5 &&
                deck.timeAtPosition(time) <= now() + 40 &&
                time + 16 * beatLength <= lastBeat);

            position ??= nextBeatAfter(deck, downbeatTimes(outgoing), 2.5);

            if (position === null || position === undefined) return null;

            at = deck.timeAtPosition(position);
            match = matchAt(at);

            if (!match) return null;

            span = Continua.PlayerMixLengths.getSpanFrom(
                outgoing,
                incomingAnalysis,
                match.multiple,
                outgoing.beats.indexOf(position),
                Math.min(32, Math.floor((lastBeat - position) / beatLength)));
        }
        else {

            match = matchAt(deck.timeAtPosition(outgoing.mixOut.time));

            if (!match) return null;

            // The best that there's still time for.
            span = Continua.PlayerMixLengths.getSpans(outgoing, incomingAnalysis, match.multiple)
                .find(item => deck.timeAtPosition(item.outTime) >= now() + 1);

            if (!span) return null;

            at = deck.timeAtPosition(span.outTime);
            match = matchAt(at);

            if (span.beats > 64) {
                style = Continua.PlayerMixStyles.choose(outgoing, incomingAnalysis, span);
            }
        }

        if (!span || !match || !(at >= now() + 1)) return null;

        return {
            type: "beatmix",
            trackId,
            at,
            beats: span.beats,
            ...style,
            tempo: match.tempo,
            rate: match.rate,
            multiple: match.multiple,
            offset: span.inTime,
            isAsap: !!asap
        };
    };

    /**
     * Plans a transition that doesn't need the tracks to match: an echo or a brake on a
     * downbeat for a track with a beat, and otherwise a fade.
     */
    const planFallback = (deck, trackId, incomingAnalysis, asap) => {

        const outgoing = deck.analysis;
        const offset = musicStart(incomingAnalysis);

        if (outgoing?.beats?.length >= 16) {

            const downbeats = downbeatTimes(outgoing);
            let position;

            if (asap) {
                position = nextBeatAfter(deck, downbeats, 1.5);
            }
            else {

                // The last phrase start (or else downbeat) a few beats before the music ends,
                // if it's near the end.
                const lastBeat = outgoing.beats[outgoing.beats.length - 1];
                const beatLength = 60 / outgoing.bpm;
                const latest = lastBeat - 4 * beatLength;
                const phrases = phraseTimes(outgoing)
                    .filter(time => time <= latest && time >= deck.duration - 45);

                position = phrases.length
                    ? phrases[phrases.length - 1]
                    : downbeats.filter(time => time <= latest).pop();
            }

            if (position !== null && position !== undefined &&
                deck.timeAtPosition(position) > now() + 0.5) {

                lastFallback = lastFallback === "echo" ? "brake" : "echo";

                return {
                    type: lastFallback,
                    trackId,
                    at: deck.timeAtPosition(position),
                    offset,
                    isAsap: !!asap
                };
            }
        }

        const fadeLength = asap ? 3 : 8;
        const at = asap ? now() + 0.3 : deck.timeAtPosition(Math.max(
            deck.positionAt(now()) + 0.3,
            deck.duration - fadeLength));

        return { type: "fade", trackId, at, fadeLength, offset, isAsap: !!asap };
    };

    const planTransition = (deck, trackId, incomingAnalysis, asap) => {

        const beatmix = State.autoMix || asap
            ? planBeatmix(deck, trackId, incomingAnalysis, asap)
            : null;

        return beatmix || planFallback(deck, trackId, incomingAnalysis, asap);
    };

    /**
     * Plans the transition to the next track in the queue, once both tracks' analyses are
     * known.
     */
    const planNext = async () => {

        if (State.planning || State.plan || !State.current || State.queue.length === 0) return;

        const deck = State.current;
        const trackId = State.queue[0];

        State.planning = (async () => {

            try {

                deck.analysis ??= await Continua.AnalysisQueue.ensure(deck.trackId)
                    .catch(() => null);

                const incomingAnalysis = await Continua.AnalysisQueue.ensure(trackId)
                    .catch(() => null);

                // Started decoding now, as it takes a moment.
                Continua.Decoder.decode(trackId).catch(() => { });

                if (State.current === deck && State.queue[0] === trackId && !State.plan &&
                    !State.queueHolders.size) {

                    State.plan = planTransition(deck, trackId, incomingAnalysis, false);
                    State.changed();
                }
            }
            finally {

                State.planning = null;
            }
        })();
    };

    return {
        downbeatTimes,
        planFallback,
        planTransition,
        planNext
    };
})();
