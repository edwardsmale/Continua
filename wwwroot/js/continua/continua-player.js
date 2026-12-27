/**
 * Continua.Player: plays the tracks, through the Web Audio API, and goes from one to the next in
 * the queue, beat matched where it can.
 *
 * Each playing track is a deck: its decoded audio, played from an offset at a rate (which changes
 * its tempo and pitch together, as a record deck does), through a low-shelf EQ (for the bass swap)
 * and a gain.  The deck keeps the rate's schedule, so it can say where in the track it will be at
 * any moment, and when it will reach any point in it: everything is scheduled on the audio
 * clock, so the beats of two decks line up to the sample.
 *
 * A transition from the playing track (A) to the next (B) is one of:
 *
 * - beatmix: B starts on A's mix-out (a phrase start near A's end) from its own mix-in (a phrase
 *   start near its start), at the rate that makes its tempo A's, faded in over the first half of
 *   the mix while A plays on; half way, on a bar line, the bass swaps (A's low end is cut, B's
 *   let in), and A fades out over the second half.  B then drifts back to its own tempo over 32
 *   beats.  Their tempos must be within MAX_RATE_CHANGE of each other (or of half or double).
 * - echo: A is cut on a downbeat, its last beat echoing out in time, under a rising noise
 *   sweep, and B comes in two beats later.
 * - brake: A slows to a stop, as a record does when the deck's turned off, and B starts.
 * - fade: A fades out at its end, as B starts.  For a track without a beat.
 * - skip: A quick crossfade, for the Next button.
 *
 * Mixing is opportunistic: a beatmix where the tracks allow it, and otherwise an echo or a brake
 * (or a fade).
 */
(() => {

    "use strict";

    const Continua = window.Continua = window.Continua || {};

    const SAMPLE_RATE = 44100;

    // The most a track's speed is changed to match another's.
    const MAX_RATE_CHANGE = 0.08;

    // How far ahead the transitions and clicks are scheduled.
    const SCHEDULE_AHEAD = 1.5;
    const CLICK_LOOKAHEAD = 0.6;

    // The bass cut, in dB.
    const BASS_CUT = -36;

    // A curve rising from 0 to 1 (or falling from 1 to 0), with equal power across a crossfade.
    const fadeCurve = (rising) => {

        const curve = new Float32Array(64);

        for (let i = 0; i < 64; i++) {

            const x = i / 63;

            curve[i] = rising ? Math.sin(x * Math.PI / 2) : Math.cos(x * Math.PI / 2);
        }

        return curve;
    };

    // -------------------------------------------------------------------------------------------
    // Deck
    // -------------------------------------------------------------------------------------------

    class Deck {

        constructor(player, trackId, buffer, analysis) {

            const context = player.context;

            this.player = player;
            this.trackId = trackId;
            this.buffer = buffer;
            this.analysis = analysis;
            this.duration = buffer.duration;

            this.eq = context.createBiquadFilter();
            this.eq.type = "lowshelf";
            this.eq.frequency.value = 250;
            this.eq.gain.value = 0;

            this.gain = context.createGain();

            this.eq.connect(this.gain);
            this.gain.connect(player.master);

            this.source = null;
            this.segments = [];
            this.stopTime = Infinity;
            this.hasEnded = false;

            // The beat index the clicks have been scheduled up to.
            this.clickedUpTo = -1;
        }

        /**
         * Starts the track at the given time, from the given offset (seconds into it), at the
         * given rate.
         */
        start(when, offset, rate) {

            const source = this.player.context.createBufferSource();

            source.buffer = this.buffer;
            source.playbackRate.setValueAtTime(rate, 0);
            source.connect(this.eq);
            source.start(when, Math.max(0, offset));
            source.onended = () => {

                if (this.source !== source) return;

                this.hasEnded = true;
                this.player.deckEnded(this);
            };

            this.source = source;
            this.segments = [{ t0: when, p0: offset, r0: rate, t1: Infinity, r1: rate }];
            this.stopTime = Infinity;
            this.hasEnded = false;
            this.clickedUpTo = this.analysis ? this.beatIndexAtPosition(offset) - 1 : -1;
        }

        stop(when) {

            this.stopTime = Math.min(this.stopTime, when);

            try {

                this.source?.stop(when);
            }
            catch (error) {

                // Already stopped.
            }
        }

        /**
         * Takes the deck's nodes away, after it has stopped.
         */
        dispose() {

            this.stop(0);
            this.source?.disconnect();
            this.gain.disconnect();
            this.source = null;
        }

        segmentAt(t) {

            let segment = this.segments[0];

            for (const candidate of this.segments) {

                if (candidate.t0 <= t) segment = candidate;
            }

            return segment;
        }

        static positionIn(segment, t) {

            const dt = t - segment.t0;

            if (segment.t1 === Infinity || segment.r1 === segment.r0) return segment.p0 + segment.r0 * dt;

            const span = segment.t1 - segment.t0;

            return segment.p0 + segment.r0 * dt + 0.5 * (segment.r1 - segment.r0) / span * dt * dt;
        }

        /**
         * Gets where in the track (seconds) the deck is, or will be, at the audio clock's time t.
         */
        positionAt(t) {

            if (this.segments.length === 0) return 0;

            return Deck.positionIn(this.segmentAt(t), Math.min(t, this.stopTime));
        }

        /**
         * Gets the deck's rate at the audio clock's time t.
         */
        rateAt(t) {

            const segment = this.segmentAt(t);

            if (segment.t1 === Infinity || segment.r1 === segment.r0) return segment.r0;

            const fraction = Math.min(1, Math.max(0, (t - segment.t0) / (segment.t1 - segment.t0)));

            return segment.r0 + (segment.r1 - segment.r0) * fraction;
        }

        /**
         * Gets the audio clock's time at which the deck reaches the position (seconds into the
         * track), or Infinity if it never will.
         */
        timeAtPosition(position) {

            for (let i = 0; i < this.segments.length; i++) {

                const segment = this.segments[i];
                const endPosition = segment.t1 === Infinity ? Infinity : Deck.positionIn(segment, segment.t1);

                if (position > endPosition && i < this.segments.length - 1) continue;

                const p = position - segment.p0;

                if (segment.t1 === Infinity || segment.r1 === segment.r0) {

                    return segment.r0 > 0 ? segment.t0 + p / segment.r0 : Infinity;
                }

                // p = r0 * dt + 0.5 * k * dt^2, for the ramp's slope k.
                const k = (segment.r1 - segment.r0) / (segment.t1 - segment.t0);
                const discriminant = segment.r0 * segment.r0 + 2 * k * p;

                if (discriminant < 0) return Infinity;

                return segment.t0 + (-segment.r0 + Math.sqrt(discriminant)) / k;
            }

            return Infinity;
        }

        /**
         * Changes the rate steadily from what it is at `from` to `rate` at `to`.
         */
        rampRate(from, to, rate) {

            const startRate = this.rateAt(from);
            const startPosition = this.positionAt(from);
            const param = this.source.playbackRate;

            this.segments = this.segments.filter(segment => segment.t0 < from);

            const last = this.segments[this.segments.length - 1];

            if (last) {

                last.r1 = last.t1 === Infinity || last.r1 === last.r0 ? last.r0 : this.rateAtSegment(last, from);
                last.t1 = from;
            }

            this.segments.push({ t0: from, p0: startPosition, r0: startRate, t1: to, r1: rate });

            const ramp = this.segments[this.segments.length - 1];

            this.segments.push({ t0: to, p0: Deck.positionIn(ramp, to), r0: rate, t1: Infinity, r1: rate });

            param.cancelScheduledValues(from);
            param.setValueAtTime(startRate, from);
            param.linearRampToValueAtTime(rate, to);
        }

        rateAtSegment(segment, t) {

            const fraction = Math.min(1, Math.max(0, (t - segment.t0) / (segment.t1 - segment.t0)));

            return segment.r0 + (segment.r1 - segment.r0) * fraction;
        }

        /**
         * Plays at each step's rate from its time until the next step's (and the last's from then on),
         * replacing any change after the first.
         */
        setRates(steps) {

            const from = steps[0].t;
            const param = this.source.playbackRate;
            let position = this.positionAt(from);

            this.segments = this.segments.filter(segment => segment.t0 < from);

            const last = this.segments[this.segments.length - 1];

            if (last) {

                last.r1 = last.t1 === Infinity || last.r1 === last.r0 ? last.r0 : this.rateAtSegment(last, from);
                last.t1 = from;
            }

            param.cancelScheduledValues(from);

            steps.forEach((step, i) => {

                const until = i + 1 < steps.length ? steps[i + 1].t : Infinity;

                this.segments.push({ t0: step.t, p0: position, r0: step.rate, t1: until, r1: step.rate });
                param.setValueAtTime(step.rate, step.t);

                if (until !== Infinity) position += step.rate * (until - step.t);
            });
        }

        /**
         * Holds the rate from `from` at what it is then, cancelling any change after.
         */
        holdRate(from) {

            this.rampRate(from, from + 0.001, this.rateAt(from));
        }

        // The index of the first beat at or after the position.
        beatIndexAtPosition(position) {

            const beats = this.analysis?.beats || [];
            let low = 0;
            let high = beats.length;

            while (low < high) {

                const middle = (low + high) >> 1;

                if (beats[middle] < position) low = middle + 1;
                else high = middle;
            }

            return low;
        }

        // The tempo the deck is playing at, at the audio clock's time t, from its local BPM.
        tempoAt(t) {

            const analysis = this.analysis;

            if (!analysis?.beats?.length) return null;

            const index = Math.min(analysis.beats.length - 2, Math.max(1, this.beatIndexAtPosition(this.positionAt(t))));
            const from = Math.max(0, index - 8);
            const to = Math.min(analysis.beats.length - 1, index + 8);
            const beatLength = (analysis.beats[to] - analysis.beats[from]) / (to - from);

            return 60 / beatLength * this.rateAt(t);
        }
    }

    // -------------------------------------------------------------------------------------------
    // Player
    // -------------------------------------------------------------------------------------------

    Continua.Player = (() => {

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

        const player = { context, master };

        let current = null;
        let incoming = null;

        // The next transition, until it's done: { type, trackId, at, ... }.  Once scheduled on the
        // audio clock, it's committed and can't be changed.
        let plan = null;
        let planning = null;

        let queue = [];
        let history = [];

        let isPaused = false;
        let volume = 0.8;
        let autoMix = true;

        // What holds the queue for now (such as "tests" while test cases are listened to): while
        // anything does, the player moves on to nothing by itself, mixing or otherwise, but stops at
        // the end of the track.
        const queueHolders = new Set();
        let returnToOwnTempo = true;
        let lastFallback = "brake";

        // Whether to click on the playing tracks' beats, with different clicks for downbeats and phrase starts.
        let isClicking = false;

        let clickBuffers = null;

        let lastError = null;

        const changed = () => Continua.Events.continuaPlayerChanged.notify();

        const queueChanged = () => {

            Continua.Store.setSetting("queue", queue);
            Continua.Events.continuaQueueChanged.notify();

            // A transition not yet scheduled is planned again, for the new next track.
            if (plan && !plan.committed && !plan.isAsap) plan = null;
        };

        const now = () => context.currentTime;

        const getContext = () => context;

        // ---------------------------------------------------------------------------------------
        // The state, for the page
        // ---------------------------------------------------------------------------------------

        const describeDeck = (deck) => deck && {
            trackId: deck.trackId,
            position: Math.max(0, deck.positionAt(now())),
            duration: deck.duration,
            rate: deck.rateAt(now()),
            tempo: deck.tempoAt(now()),
            analysis: shownAnalysis(deck)
        };

        const getState = () => ({
            current: describeDeck(current),
            incoming: describeDeck(incoming),
            isPlaying: !!current && !isPaused,
            isPaused,
            plan: plan && { type: plan.type, trackId: plan.trackId, at: plan.at, end: plan.end, committed: !!plan.committed, inSeconds: plan.at - now() },
            queue: queue.slice(),
            volume,
            autoMix,
            isQueueHeld: queueHolders.size > 0,
            returnToOwnTempo,
            isClicking,
            error: lastError
        });

        // ---------------------------------------------------------------------------------------
        // Starting tracks
        // ---------------------------------------------------------------------------------------

        // The audio must be allowed to play by a click before the first track.
        const resume = async () => {

            if (context.state === "suspended" && !isPaused) await context.resume();
        };

        const loadDeck = async (trackId) => {

            const buffer = await Continua.Decoder.decode(trackId);
            let analysis = await Continua.Analyser.getAnalysis(trackId);

            // Analysed now if it hasn't been, but not waited for: it's needed only for mixing, by
            // when it'll be done.
            if (!analysis) {

                Continua.Analyser.ensure(trackId).then(result => {

                    if (current?.trackId === trackId && !current.analysis) current.analysis = result;
                    if (incoming?.trackId === trackId && !incoming.analysis) incoming.analysis = result;

                    changed();
                }).catch(() => { });
            }

            return new Deck(player, trackId, buffer, analysis);
        };

        // Gets where a track's music starts, from its waveform, as some start with silence.
        const musicStart = (analysis) => {

            if (!analysis?.overview) return 0;

            const overview = analysis.overview;

            for (let c = 0; c < overview.length / 4; c++) {

                if (overview[c * 4] > 24) return Math.max(0, c / analysis.overviewRate - 0.05);
            }

            return 0;
        };

        /**
         * Ends whatever is playing, quickly, without a transition.
         */
        const stopAll = (fadeTime) => {

            const end = now() + (fadeTime || 0.05);

            for (const deck of [current, incoming]) {

                if (!deck) continue;

                deck.gain.gain.cancelScheduledValues(now());
                deck.gain.gain.setValueAtTime(deck.gain.gain.value, now());
                deck.gain.gain.linearRampToValueAtTime(0, end);
                deck.stop(end + 0.02);

                setTimeout(() => deck.dispose(), (fadeTime || 0.05) * 1000 + 200);
            }

            current = null;
            incoming = null;
            plan = null;
        };

        /**
         * Plays the track now, from the start (or the offset), ending whatever is playing.
         */
        const playNow = async (trackId, offset) => {

            lastError = null;

            try {

                await resume();

                if (isPaused) await togglePause();

                const deck = await loadDeck(trackId);

                if (current) history.push(current.trackId);

                stopAll(0.25);

                deck.start(now() + 0.05, offset || 0, 1);
                current = deck;
            }
            catch (error) {

                lastError = error.message;
                Ren.PopupErrorMessage("Continua couldn't play the track.\n\n" + Ren.HtmlUtils.escapeHtml(error.message), { title: "Not played" });
            }

            changed();
        };

        // ---------------------------------------------------------------------------------------
        // The queue
        // ---------------------------------------------------------------------------------------

        const addToQueue = (trackIds) => {

            trackIds = [].concat(trackIds);

            if (!current && queue.length === 0 && trackIds.length) {

                playNow(trackIds[0]);
                trackIds = trackIds.slice(1);
            }

            queue.push(...trackIds);
            queueChanged();
            trackIds.forEach(id => Continua.Analyser.ensure(id).catch(() => { }));
        };

        const playNext = (trackIds) => {

            trackIds = [].concat(trackIds);

            if (!current && queue.length === 0 && trackIds.length) {

                playNow(trackIds[0]);
                trackIds = trackIds.slice(1);
            }

            queue.unshift(...trackIds);
            queueChanged();
            trackIds.forEach(id => Continua.Analyser.ensure(id).catch(() => { }));
        };

        const removeFromQueue = (index) => {

            queue.splice(index, 1);
            queueChanged();
        };

        const moveInQueue = (from, to) => {

            const [trackId] = queue.splice(from, 1);

            queue.splice(to, 0, trackId);
            queueChanged();
        };

        const clearQueue = () => {

            queue = [];
            queueChanged();
        };

        /**
         * Replaces the queue with the tracks, and plays the first (as for playing a playlist).
         */
        const playAll = (trackIds) => {

            queue = trackIds.slice(1);
            queueChanged();

            if (trackIds.length) playNow(trackIds[0]);
        };

        const shuffleQueue = () => {

            for (let i = queue.length - 1; i > 0; i--) {

                const j = Math.floor(Math.random() * (i + 1));

                [queue[i], queue[j]] = [queue[j], queue[i]];
            }

            queueChanged();
        };

        // How much tempo difference (as a rate change) a shuffle for mixing prefers between tracks:
        // the closer, the likelier, by this scale.
        const SHUFFLE_TEMPO_SCALE = 0.012;

        // How much likelier a track is next in a shuffle for mixing if it's by another artist.
        const SHUFFLE_OTHER_ARTIST = 4;

        // How many shuffles for mixing are made, for a list of up to 300 tracks, to take the best.
        const SHUFFLE_TRIES = 20;

        /**
         * Gets how far apart two tempos are for beat matching, as the rate change it takes, at the
         * same tempo or half or double it.
         */
        const tempoDistance = (fromBpm, toBpm) => Math.min(...[1, 2, 0.5].map(multiple => Math.abs(Math.log(fromBpm / (toBpm * multiple)))));

        /**
         * Gets the tracks in an order in which each mixes well into the next, but still a shuffle:
         * from a random first, each next one picked at random, much likelier the nearer its tempo
         * is to the one before's (only neighbours' tempos matter, so the tempo may drift a long way
         * through the list), if it's by another artist, and if few tracks left are near its tempo, so
         * that those aren't left to the end with nothing to mix from.  Of several such orders (for a
         * list short enough), the one with the fewest steps too big to beat match, and then the
         * smallest steps, is taken.  Tracks that can't be beat matched (not analysed yet, or with no
         * mix points) go at the end, shuffled.
         */
        const shuffleForMixing = (trackIds) => {

            const tracks = trackIds.map(id => Continua.Library.getTrack(id)).filter(Boolean);
            const mixable = tracks.filter(track => track.bpm && track.canMix);
            const others = tracks.filter(track => !(track.bpm && track.canMix));
            const reach = Math.log(1 + MAX_RATE_CHANGE);

            // Each track's neighbours: those it could be beat matched with.
            const neighbours = mixable.map(track => mixable.flatMap((other, j) => other !== track && tempoDistance(track.bpm, other.bpm) <= reach ? [j] : []));

            const makeOrder = () => {

                const left = new Set(mixable.map((_, i) => i));
                const nearby = neighbours.map(list => list.length);
                const order = [];

                const take = (index) => {

                    left.delete(index);
                    order.push(index);

                    for (const j of neighbours[index]) nearby[j]--;
                };

                if (mixable.length) take(Math.floor(Math.random() * mixable.length));

                while (left.size) {

                    const last = mixable[order[order.length - 1]];
                    const candidates = [...left];

                    // Falling off with the tempo change from the last track, and to almost nothing
                    // beyond what the player can beat match; likelier for another artist, and for a
                    // track with few others left to mix from.
                    const weights = candidates.map(index => {

                        const track = mixable[index];
                        const distance = tempoDistance(last.bpm, track.bpm);
                        const artist = track.artist && track.artist === last.artist ? 1 : SHUFFLE_OTHER_ARTIST;

                        return Math.exp(-distance / SHUFFLE_TEMPO_SCALE) * artist * (distance <= reach ? 1 : 1e-6) / Math.sqrt(1 + nearby[index]);
                    });

                    let pick = Math.random() * weights.reduce((sum, weight) => sum + weight, 0);
                    let k = 0;

                    while (k < weights.length - 1 && pick >= weights[k]) pick -= weights[k++];

                    take(candidates[k]);
                }

                return order;
            };

            // An order's cost: its steps too big to beat match, and then the sum of its steps.
            const cost = (order) => {

                let tooBig = 0;
                let total = 0;

                for (let i = 1; i < order.length; i++) {

                    const distance = tempoDistance(mixable[order[i - 1]].bpm, mixable[order[i]].bpm);

                    if (distance > reach) tooBig++;

                    total += distance;
                }

                return tooBig * 1000 + total;
            };

            const tries = mixable.length <= 300 ? SHUFFLE_TRIES : mixable.length <= 1500 ? 3 : 1;
            let best = null;
            let bestCost = Infinity;

            for (let i = 0; i < tries; i++) {

                const order = makeOrder();
                const orderCost = cost(order);

                if (orderCost < bestCost) {

                    best = order;
                    bestCost = orderCost;
                }
            }

            for (let i = others.length - 1; i > 0; i--) {

                const j = Math.floor(Math.random() * (i + 1));

                [others[i], others[j]] = [others[j], others[i]];
            }

            return [...(best || []).map(index => mixable[index].id), ...others.map(track => track.id)];
        };

        // ---------------------------------------------------------------------------------------
        // Planning the transitions
        // ---------------------------------------------------------------------------------------

        /**
         * Gets the rate that makes the incoming track's tempo the outgoing one's, at the same tempo
         * or at half or double it, or null if none is within MAX_RATE_CHANGE.
         */
        const matchRate = (tempo, incomingBpm) => {

            let best = null;

            for (const multiple of [1, 2, 0.5]) {

                const rate = tempo / (incomingBpm * multiple);

                if (Math.abs(rate - 1) <= MAX_RATE_CHANGE && (!best || Math.abs(rate - 1) < Math.abs(best.rate - 1))) {

                    best = { rate, multiple };
                }
            }

            return best;
        };

        // The times (seconds into the track) of a deck's downbeats and phrase starts.
        const downbeatTimes = (analysis) => analysis.beats.filter((_, index) => index % 4 === (analysis.firstDownbeat || 0) % 4);
        const phraseTimes = (analysis) => analysis.phraseStarts.map(index => analysis.beats[index]).filter(time => time !== undefined);

        // The deck's next downbeat (or phrase start) at least `lead` seconds from now.
        const nextBeatAfter = (deck, times, lead) => {

            const from = deck.positionAt(now() + lead);

            return times.find(time => time >= from && deck.timeAtPosition(time) >= now() + lead) ?? null;
        };

        /**
         * Plans a beatmix from the deck's mix-out (or, for asap, its next phrase start) into the
         * track, or returns null if the two can't be mixed.
         */
        const planBeatmix = (deck, trackId, incomingAnalysis, asap) => {

            const outgoing = deck.analysis;

            if (!outgoing?.beats?.length || !outgoing.mixOut || !incomingAnalysis?.mixIn) return null;

            const lastBeat = outgoing.beats[outgoing.beats.length - 1];
            let position;
            let maxBeats;

            if (asap) {

                // The next phrase start with at least 16 beats of A left after it, within 40
                // seconds, or else the next downbeat.
                const beatLength = 60 / (outgoing.mixOut.bpm || outgoing.bpm);

                position = phraseTimes(outgoing).find(time =>
                    deck.timeAtPosition(time) >= now() + 2.5 &&
                    deck.timeAtPosition(time) <= now() + 40 &&
                    time + 16 * beatLength <= lastBeat);

                position ??= nextBeatAfter(deck, downbeatTimes(outgoing), 2.5);

                if (position === null || position === undefined) return null;

                maxBeats = Math.min(32, Math.floor((lastBeat - position) / beatLength));
            }
            else {

                position = outgoing.mixOut.time;
                maxBeats = outgoing.mixOut.beats;
            }

            const at = deck.timeAtPosition(position);

            if (!(at >= now() + 1)) return null;

            const tempo = deck.tempoAt(at) || outgoing.mixOut.bpm * deck.rateAt(at);
            const match = matchRate(tempo, incomingAnalysis.mixIn.bpm || incomingAnalysis.bpm);

            if (!match) return null;

            // The mix's length, in the outgoing track's beats: whole bars, as many as both
            // tracks have beats for, up to 64.
            let beats = Math.min(maxBeats, Math.floor(incomingAnalysis.mixIn.beats * match.multiple), 64);

            beats = beats >= 16 ? Math.floor(beats / 8) * 8 : Math.floor(beats / 4) * 4;

            if (beats < 8) return null;

            return {
                type: "beatmix",
                trackId,
                at,
                beats,
                tempo,
                rate: match.rate,
                multiple: match.multiple,
                offset: incomingAnalysis.mixIn.time,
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
                    const phrases = phraseTimes(outgoing).filter(time => time <= latest && time >= deck.duration - 45);

                    position = phrases.length ? phrases[phrases.length - 1] : downbeats.filter(time => time <= latest).pop();
                }

                if (position !== null && position !== undefined && deck.timeAtPosition(position) > now() + 0.5) {

                    lastFallback = lastFallback === "echo" ? "brake" : "echo";

                    return { type: lastFallback, trackId, at: deck.timeAtPosition(position), offset, isAsap: !!asap };
                }
            }

            const fadeLength = asap ? 3 : 8;
            const at = asap ? now() + 0.3 : deck.timeAtPosition(Math.max(deck.positionAt(now()) + 0.3, deck.duration - fadeLength));

            return { type: "fade", trackId, at, fadeLength, offset, isAsap: !!asap };
        };

        const planTransition = (deck, trackId, incomingAnalysis, asap) => {

            const beatmix = autoMix || asap ? planBeatmix(deck, trackId, incomingAnalysis, asap) : null;

            return beatmix || planFallback(deck, trackId, incomingAnalysis, asap);
        };

        /**
         * Plans the transition to the next track in the queue, once both tracks' analyses are
         * known.
         */
        const planNext = async () => {

            if (planning || plan || !current || queue.length === 0) return;

            const deck = current;
            const trackId = queue[0];

            planning = (async () => {

                try {

                    deck.analysis ??= await Continua.Analyser.ensure(deck.trackId).catch(() => null);

                    const incomingAnalysis = await Continua.Analyser.ensure(trackId).catch(() => null);

                    // Started decoding now, as it takes a moment.
                    Continua.Decoder.decode(trackId).catch(() => { });

                    if (current === deck && queue[0] === trackId && !plan && !queueHolders.size) {

                        plan = planTransition(deck, trackId, incomingAnalysis, false);
                        changed();
                    }
                }
                finally {

                    planning = null;
                }
            })();
        };

        /**
         * Mixes the track in as soon as it can: on the playing track's next phrase start, beat
         * matched if they match, and otherwise with an echo or a brake on its next downbeat.
         */
        const mixNow = async (trackId) => {

            if (!current) return playNow(trackId);

            await resume();

            if (plan?.committed) {

                Ren.PopupErrorMessage("A mix is already under way.  Try again once it's finished.", { title: "Mixing" });
                return;
            }

            // Next in the queue, so that the mix leads into it.
            const index = queue.indexOf(trackId);

            if (index !== 0) {

                if (index > 0) queue.splice(index, 1);

                queue.unshift(trackId);
                Continua.Store.setSetting("queue", queue);
                Continua.Events.continuaQueueChanged.notify();
            }

            const deck = current;

            plan = { type: "preparing", trackId, at: Infinity, isAsap: true };
            changed();

            try {

                deck.analysis ??= await Continua.Analyser.ensure(deck.trackId).catch(() => null);

                const incomingAnalysis = await Continua.Analyser.ensure(trackId).catch(() => null);

                await Continua.Decoder.decode(trackId);

                if (current !== deck) return;

                plan = planTransition(deck, trackId, incomingAnalysis, true);
            }
            catch (error) {

                plan = null;
                lastError = error.message;
            }

            changed();
        };

        /**
         * Goes on to the next track at once, with a quick crossfade.
         */
        const next = async () => {

            if (queue.length === 0) {

                if (current) history.push(current.trackId);

                stopAll(0.5);
                changed();

                return;
            }

            if (!current) return playNow(queue.shift()).then(queueChanged);

            if (plan?.committed) return;

            await resume();

            const trackId = queue[0];

            plan = { type: "preparing", trackId, at: Infinity, isAsap: true };

            try {

                await Continua.Decoder.decode(trackId);
            }
            catch (error) {

                plan = null;
                queue.shift();
                queueChanged();
                Ren.PopupErrorMessage(Ren.HtmlUtils.escapeHtml(error.message), { title: "Not played" });

                return;
            }

            plan = { type: "skip", trackId, at: now() + 0.1, offset: 0, isAsap: true };
            changed();
        };

        /**
         * Goes back to the start of the track, or, near its start, to the track before.
         */
        const previous = () => {

            if (current && current.positionAt(now()) > 5) return seek(0);

            const trackId = history.pop();

            if (!trackId) return current ? seek(0) : null;

            if (current) {

                queue.unshift(current.trackId);
                queueChanged();
            }

            const before = history.slice();

            return playNow(trackId).then(() => { history = before; });
        };

        // ---------------------------------------------------------------------------------------
        // Carrying out the transitions
        // ---------------------------------------------------------------------------------------

        const commit = async () => {

            const outgoing = current;
            const transition = plan;
            const trackId = transition.trackId;

            transition.committed = true;

            let deck;

            try {

                deck = await loadDeck(trackId);
            }
            catch (error) {

                // The next track can't be played: it's taken out of the queue, and the playing
                // track plays on.
                plan = null;

                if (queue[0] === trackId) queue.shift();

                queueChanged();
                lastError = error.message;
                changed();

                return;
            }

            if (current !== outgoing || plan !== transition) {

                deck.dispose();
                return;
            }

            // A beatmix too late to start on the beat becomes a transition that needn't be.
            if (transition.type === "beatmix" && transition.at < now() + 0.05) {

                Object.assign(transition, planFallback(outgoing, trackId, deck.analysis, true), { committed: true });
            }

            const at = Math.max(transition.at, now() + 0.05);

            if (transition.type === "beatmix") scheduleBeatmix(outgoing, deck, transition, at);
            else if (transition.type === "echo") scheduleEcho(outgoing, deck, transition, at);
            else if (transition.type === "brake") scheduleBrake(outgoing, deck, transition, at);
            else if (transition.type === "fade") scheduleFade(outgoing, deck, transition, at);
            else scheduleSkip(outgoing, deck, transition, at);

            incoming = deck;

            if (queue[0] === trackId) queue.shift();

            queueChanged();
            changed();
        };

        /**
         * Gets where (seconds into the track) a beat is, by a beat index that may be fractional (between
         * beats, in step) or beyond the track's beats (carried on at the nearest 8 beats' length).
         */
        const beatPosition = (beats, index) => {

            const last = beats.length - 1;

            if (index < 0) return beats[0] + index * (beats[Math.min(8, last)] - beats[0]) / Math.min(8, last);

            if (index > last) return beats[last] + (index - last) * (beats[last] - beats[Math.max(0, last - 8)]) / Math.min(8, last);

            const below = Math.floor(index);

            return below === index ? beats[below] : beats[below] + (index - below) * (beats[below + 1] - beats[below]);
        };

        // The beat index (fractional) of a position in the track, between the beats either side.
        const beatIndexOf = (beats, position) => {

            let low = 0;
            let high = beats.length - 1;

            if (position <= beats[0]) return (position - beats[0]) / (beats[1] - beats[0]);
            if (position >= beats[high]) return high + (position - beats[high]) / (beats[high] - beats[high - 1]);

            while (high - low > 1) {

                const middle = (low + high) >> 1;

                if (beats[middle] <= position) low = middle;
                else high = middle;
            }

            return low + (position - beats[low]) / (beats[high] - beats[low]);
        };

        /**
         * Gets the incoming track's rate for each of the outgoing track's beats in a mix, so that
         * each of its beats lands on the outgoing one's, however either's own tempo changes: for
         * each beat, its stretch of the incoming track over the time the outgoing beat takes.  Or
         * null if either track's beats there aren't usable.
         *
         *  {Array} Steps of { t: when (the audio clock), rate }, one to a beat, and the
         *     times of the outgoing track's beats in the mix, from its first to its last.
         */
        const lockToBeats = (outgoing, deck, transition, at) => {

            const outBeats = outgoing.analysis?.beats;
            const inBeats = deck.analysis?.beats;

            if (!(outBeats?.length >= 16) || !(inBeats?.length >= 16)) return null;

            // The beats the mix starts on, in each track.
            const outFirst = Math.round(beatIndexOf(outBeats, outgoing.positionAt(at)));
            const inFirst = Math.round(beatIndexOf(inBeats, transition.offset));
            const multiple = transition.multiple || 1;

            // The incoming track's position for the outgoing track's kth beat of the mix: a beat to
            // a beat, or at half or double time, a beat to two or two to a beat.
            const inPosition = (k) => beatPosition(inBeats, inFirst + k / multiple);

            const times = [];

            for (let k = 0; k <= transition.beats; k++) times.push(outgoing.timeAtPosition(beatPosition(outBeats, outFirst + k)));

            const steps = [];

            for (let k = 0; k < transition.beats; k++) {

                const duration = times[k + 1] - times[k];
                const rate = (inPosition(k + 1) - inPosition(k)) / duration;

                // A beat that would need the incoming track far off its own speed is one wrongly
                // found: the mix is played at the planned rate instead.
                if (!(duration > 0) || !(Math.abs(rate - transition.rate) <= MAX_RATE_CHANGE)) return null;

                steps.push({ t: times[k], rate });
            }

            return { steps, times, offset: inPosition(0) };
        };

        const scheduleBeatmix = (outgoing, deck, transition, at) => {

            // The outgoing track's rate is held from here, so that its beats' times are known.
            outgoing.holdRate(at - 0.01);

            const locked = lockToBeats(outgoing, deck, transition, at);
            const beatLength = 60 / transition.tempo;

            // On the outgoing track's beats: the bass swaps half way through, on a bar line.
            const start = locked ? locked.times[0] : at;
            const end = locked ? locked.times[transition.beats] : at + transition.beats * beatLength;
            const middle = locked ? locked.times[transition.beats / 2] : at + transition.beats * beatLength / 2;
            at = start;

            deck.gain.gain.setValueAtTime(0, 0);
            deck.gain.gain.setValueCurveAtTime(fadeCurve(true), at, middle - at);

            deck.eq.gain.setValueAtTime(BASS_CUT, 0);
            deck.eq.gain.setValueAtTime(BASS_CUT, middle - 0.02);
            deck.eq.gain.linearRampToValueAtTime(0, middle + 0.02);

            outgoing.eq.gain.setValueAtTime(0, middle - 0.02);
            outgoing.eq.gain.linearRampToValueAtTime(BASS_CUT, middle + 0.02);

            outgoing.gain.gain.setValueAtTime(1, middle);
            outgoing.gain.gain.setValueCurveAtTime(fadeCurve(false), middle, end - middle);

            outgoing.stop(end + 0.05);

            // Beat by beat, its beats on the outgoing track's, or else at the planned rate.
            if (locked) {

                deck.start(at, locked.offset, locked.steps[0].rate);
                deck.setRates([...locked.steps, { t: end, rate: locked.steps[locked.steps.length - 1].rate }]);
            }
            else {

                deck.start(at, transition.offset, transition.rate);
            }

            // Back to its own tempo, gradually, once the outgoing track has gone.
            if (returnToOwnTempo && Math.abs(deck.rateAt(end) - 1) > 0.0005) {

                deck.rampRate(end, end + 32 * beatLength, 1);
            }

            transition.isBeatLocked = !!locked;

            transition.end = end;
        };

        /**
         * A rising sweep of filtered noise, ending at the given time.
         */
        const scheduleSweep = (end, length) => {

            const noise = context.createBuffer(1, Math.ceil(SAMPLE_RATE * length), SAMPLE_RATE);
            const data = noise.getChannelData(0);

            for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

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

            outgoing.gain.connect(send);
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

        const scheduleBrake = (outgoing, deck, transition, at) => {

            const length = 1.6;

            outgoing.rampRate(at, at + length, 0.05);
            outgoing.gain.gain.setValueAtTime(1, at + length * 0.6);
            outgoing.gain.gain.linearRampToValueAtTime(0, at + length);
            outgoing.stop(at + length + 0.05);

            const start = at + length * 0.85;

            deck.gain.gain.setValueAtTime(0, 0);
            deck.gain.gain.setValueAtTime(0, start);
            deck.gain.gain.linearRampToValueAtTime(1, start + 0.05);
            deck.start(start, transition.offset, 1);

            transition.end = at + length;
        };

        const scheduleFade = (outgoing, deck, transition, at) => {

            const length = transition.fadeLength || 8;

            outgoing.gain.gain.setValueAtTime(outgoing.gain.gain.value, at);
            outgoing.gain.gain.setValueCurveAtTime(fadeCurve(false), at, length);
            outgoing.stop(at + length + 0.05);

            const start = at + length * 0.6;

            deck.gain.gain.setValueAtTime(0, 0);
            deck.gain.gain.setValueCurveAtTime(fadeCurve(true), start, Math.min(1.5, length * 0.4));
            deck.start(start, transition.offset, 1);

            transition.end = at + length;
        };

        const scheduleSkip = (outgoing, deck, transition, at) => {

            outgoing.gain.gain.cancelScheduledValues(at);
            outgoing.gain.gain.setValueAtTime(outgoing.gain.gain.value, at);
            outgoing.gain.gain.linearRampToValueAtTime(0, at + 1.2);
            outgoing.stop(at + 1.25);

            deck.gain.gain.setValueAtTime(0, 0);
            deck.gain.gain.setValueAtTime(0, at + 0.2);
            deck.gain.gain.linearRampToValueAtTime(1, at + 0.5);
            deck.start(at + 0.2, transition.offset, 1);

            transition.end = at + 1.2;
        };

        /**
         * Called when a deck's track stops, by being stopped or by reaching its end.
         */
        player.deckEnded = (deck) => {

            if (deck !== current) return;

            // Mid-transition, the incoming track carries on.
            if (incoming) return;

            history.push(deck.trackId);
            current = null;
            plan = null;
            deck.dispose();

            // The next track, if there is one but there wasn't time to plan a transition to it, and
            // the queue isn't held.
            if (queue.length && !queueHolders.size) {

                const trackId = queue.shift();

                queueChanged();
                playNow(trackId);
            }

            changed();
        };

        // ---------------------------------------------------------------------------------------
        // Clicks (to hear the analysis)
        // ---------------------------------------------------------------------------------------

        const makeClick = (frequency, length, level) => {

            const buffer = context.createBuffer(1, Math.ceil(SAMPLE_RATE * length), SAMPLE_RATE);
            const data = buffer.getChannelData(0);

            for (let i = 0; i < data.length; i++) {

                const t = i / SAMPLE_RATE;

                data[i] = level * Math.sin(2 * Math.PI * frequency * t) * Math.exp(-t / (length / 4));
            }

            return buffer;
        };

        // Analyses being corrected in the analysis window, by track: their clicks, and the player's
        // waveform, follow the corrections before they're saved.
        const previews = new Map();

        // The analysis a deck's clicks and waveform show: the one being corrected, if it is.
        const shownAnalysis = (deck) => previews.get(deck.trackId) || deck.analysis;

        const scheduleClicks = (deck) => {

            const analysis = shownAnalysis(deck);

            if (!analysis?.beats?.length || !isClicking) return;

            clickBuffers ??= {
                beat: makeClick(1200, 0.03, 0.5),
                downbeat: makeClick(1800, 0.05, 0.7),
                phrase: makeClick(2600, 0.12, 0.9)
            };

            const horizon = now() + CLICK_LOOKAHEAD;
            const phraseStarts = new Set(analysis.phraseStarts);
            const firstDownbeat = (analysis.firstDownbeat || 0) % 4;

            let index = Math.max(deck.clickedUpTo + 1, deck.beatIndexAtPosition(deck.positionAt(now())));

            for (; index < analysis.beats.length; index++) {

                const when = deck.timeAtPosition(analysis.beats[index]);

                if (when > horizon) break;

                deck.clickedUpTo = index;

                if (when < now() || when >= deck.stopTime) continue;

                const buffer = phraseStarts.has(index) ? clickBuffers.phrase
                    : index % 4 === firstDownbeat ? clickBuffers.downbeat
                        : clickBuffers.beat;

                const source = context.createBufferSource();

                source.buffer = buffer;
                source.connect(master);
                source.start(when);

                deck.clickSources = (deck.clickSources || []).filter(item => item.when > now());
                deck.clickSources.push({ source, when });
            }
        };

        // Clicks are scheduled afresh from the playing position, those already scheduled stopped.
        const rescheduleClicks = () => {

            for (const deck of [current, incoming]) {

                if (!deck) continue;

                for (const item of deck.clickSources || []) if (item.when > now()) item.source.stop();

                deck.clickSources = [];

                if (shownAnalysis(deck)) deck.clickedUpTo = deck.beatIndexAtPosition(deck.positionAt(now())) - 1;
            }
        };

        /**
         * Has a track's clicks and waveform show an analysis being corrected, before it's saved, or
         * (with null) its own again.
         */
        const previewAnalysis = (trackId, analysis) => {

            if (analysis) previews.set(trackId, analysis);
            else previews.delete(trackId);

            rescheduleClicks();
            changed();
        };

        /**
         * Has the decks playing a track use its analysis as just saved, corrected, for their mixes too.
         */
        const useSavedAnalysis = (trackId, analysis) => {

            for (const deck of [current, incoming]) if (deck?.trackId === trackId) deck.analysis = analysis;

            rescheduleClicks();
            changed();
        };

        // A track playing that's analysed again uses its new analysis at once, not the one it was loaded with.
        Continua.Events.continuaTrackAnalysed.handle((trackId) => {

            const analysis = Continua.Analyser.getCachedAnalysis(trackId);

            if (analysis && [current, incoming].some(deck => deck?.trackId === trackId && deck.analysis !== analysis)) useSavedAnalysis(trackId, analysis);
        });

        const setIsClicking = (value) => {

            isClicking = !!value;
            rescheduleClicks();

            changed();
        };

        // ---------------------------------------------------------------------------------------
        // The scheduler
        // ---------------------------------------------------------------------------------------

        const tick = () => {

            if (isPaused) return;

            if (current && incoming && plan?.committed && now() >= plan.end) {

                // The transition is done: the incoming track is now the playing one.
                const outgoing = current;

                history.push(outgoing.trackId);
                current = incoming;
                incoming = null;
                plan = null;

                setTimeout(() => outgoing.dispose(), 500);
                changed();
            }

            if (current && !plan && queue.length && !queueHolders.size) planNext();

            if (current && plan && !plan.committed && plan.type !== "preparing" && plan.at - now() <= SCHEDULE_AHEAD) commit();

            for (const deck of [current, incoming]) if (deck) scheduleClicks(deck);
        };

        setInterval(tick, 100);

        // ---------------------------------------------------------------------------------------
        // Controls
        // ---------------------------------------------------------------------------------------

        const togglePause = async () => {

            if (!current) {

                if (queue.length) {

                    const trackId = queue.shift();

                    queueChanged();
                    await playNow(trackId);
                }

                return;
            }

            if (isPaused) {

                isPaused = false;
                await context.resume();
            }
            else {

                isPaused = true;
                await context.suspend();
            }

            changed();
        };

        /**
         * Moves the playing track to the position (seconds), abandoning any transition not yet
         * finished.
         */
        /**
         * Gets where, in a track, the bar a position is in starts and ends, from its beats, or null
         * if it has none; before the first downbeat, the first bar is taken to stretch back.
         */
        const barAround = (analysis, position) => {

            const beats = analysis?.beats;

            if (!beats || beats.length < 8) return null;

            const first = (analysis.firstDownbeat || 0) % 4;
            const last = first + Math.floor((beats.length - 1 - first) / 4) * 4;

            let index = first;

            while (index + 4 <= last && beats[index + 4] <= position) index += 4;

            // The last bar's end is a bar on from its start.
            const start = beats[index];
            const end = index + 4 <= last ? beats[index + 4] : start + (start - beats[index - 4]);

            return { start, end };
        };

        /**
         * Goes to a position in the playing track.  With keepBeat, it goes instead to the bar
         * nearest the position, as far into it as the track has got into the bar it's in, so that
         * the beat goes on as before.
         */
        const seek = async (position, { keepBeat = false } = {}) => {

            if (!current) return;

            const deck = current;
            const when = now() + 0.02;

            // The rate to play at: as it was before any transition under way (a brake slows the track
            // almost to a stop).
            const rate = deck.rateAt(plan?.committed ? Math.min(now(), plan.at) : now());

            if (keepBeat) {

                const playingBar = barAround(deck.analysis, deck.positionAt(when));
                const targetBar = barAround(deck.analysis, position);

                if (playingBar && targetBar) {

                    const fraction = (deck.positionAt(when) - playingBar.start) / (playingBar.end - playingBar.start);
                    const barLength = targetBar.end - targetBar.start;

                    // The nearer of the bar the position is in and the one after it.
                    const barStart = position - targetBar.start > barLength / 2 ? targetBar.end : targetBar.start;
                    const nextBar = barAround(deck.analysis, barStart + barLength / 2);

                    position = barStart + Math.max(0, Math.min(1, fraction)) * (nextBar.end - nextBar.start);
                }
            }

            if (incoming) {

                incoming.dispose();
                incoming = null;

                // The track it was mixing into goes back to the front of the queue.
                if (plan?.trackId) {

                    queue.unshift(plan.trackId);
                    queueChanged();
                }
            }

            plan = null;

            const gain = deck.gain.gain;
            const eq = deck.eq.gain;

            gain.cancelScheduledValues(0);
            gain.setValueAtTime(1, 0);
            eq.cancelScheduledValues(0);
            eq.setValueAtTime(0, 0);

            const old = deck.source;

            deck.source = null;

            if (old) {

                old.onended = null;
                old.stop(when);
            }

            deck.start(when, Math.max(0, Math.min(deck.duration - 0.1, position)), rate);
            changed();
        };

        const setVolume = (value) => {

            volume = Math.max(0, Math.min(1, value));
            master.gain.setTargetAtTime(volume * volume, now(), 0.02);
            Continua.Store.setSetting("volume", volume);
            changed();
        };

        const setAutoMix = (value) => {

            autoMix = !!value;
            Continua.Store.setSetting("autoMix", autoMix);

            if (plan && !plan.committed && !plan.isAsap) plan = null;

            changed();
        };

        /**
         * Holds the queue (or lets it go again, with false) for a holder: while held, the player
         * moves on to the next track neither by mixing nor at the end of the track, but stops.
         * Mixing a track in now still works.
         */
        const holdQueue = (holder, value) => {

            if (value) queueHolders.add(holder);
            else queueHolders.delete(holder);

            if (queueHolders.size && plan && !plan.committed && !plan.isAsap) plan = null;

            changed();
        };

        const setReturnToOwnTempo = (value) => {

            returnToOwnTempo = !!value;
            Continua.Store.setSetting("returnToOwnTempo", returnToOwnTempo);
            changed();
        };

        /**
         * Gets whether two tracks can be beat matched, from their analyses: whether the second's
         * tempo is within reach of the first's.
         */
        const canBeatmix = (fromAnalysis, toAnalysis) => {

            if (!fromAnalysis?.mixOut || !toAnalysis?.mixIn) return false;

            return !!matchRate(fromAnalysis.mixOut.bpm || fromAnalysis.bpm, toAnalysis.mixIn.bpm || toAnalysis.bpm);
        };

        const load = async () => {

            volume = await Continua.Store.getSetting("volume", 0.8);
            autoMix = await Continua.Store.getSetting("autoMix", true);
            returnToOwnTempo = await Continua.Store.getSetting("returnToOwnTempo", true);
            queue = await Continua.Store.getSetting("queue", []);
            master.gain.value = volume * volume;

            Continua.Events.continuaQueueChanged.notify();
            changed();
        };

        return {
            MAX_RATE_CHANGE,
            load,
            getContext,
            getState,
            playNow,
            playAll,
            addToQueue,
            playNext,
            removeFromQueue,
            moveInQueue,
            clearQueue,
            shuffleQueue,
            shuffleForMixing,
            mixNow,
            next,
            previous,
            togglePause,
            seek,
            setVolume,
            setAutoMix,
            holdQueue,
            setReturnToOwnTempo,
            setIsClicking,
            previewAnalysis,
            useSavedAnalysis,
            canBeatmix,
            now
        };
    })();
})();
