/**
 * Shuffles tracks into an order that mixes well.
 */
Continua.PlayerShuffle = (() => {

    "use strict";

    const { MAX_RATE_CHANGE, tempoDistance } = Continua.PlayerTempo;

    // How much tempo difference (as a rate change) a shuffle for mixing prefers between tracks:
    // the closer, the likelier, by this scale.
    const SHUFFLE_TEMPO_SCALE = 0.012;

    // How much likelier a track is next in a shuffle for mixing if it's by another artist.
    const SHUFFLE_OTHER_ARTIST = 4;

    // How many shuffles for mixing are made, for a list of up to 300 tracks, to take the best.
    const SHUFFLE_TRIES = 20;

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
        const neighbours = mixable.map(track => mixable.flatMap((other, j) =>
            other !== track && tempoDistance(track.bpm, other.bpm) <= reach ? [j] : []));

        const makeOrder = () => {

            const left = new Set(mixable.map((_, i) => i));
            const nearby = neighbours.map(list => list.length);
            const order = [];

            const take = (index) => {

                left.delete(index);
                order.push(index);

                for (const j of neighbours[index]) {
                    nearby[j]--;
                }
            };

            if (mixable.length) take(Math.floor(Math.random() * mixable.length));

            while (left.size) {

                const last = mixable[order[order.length - 1]];
                const candidates = Array.from(left);

                // Falling off with the tempo change from the last track, and to almost nothing
                // beyond what the player can beat match; likelier for another artist, and for a
                // track with few others left to mix from.
                const weights = candidates.map(index => {

                    const track = mixable[index];
                    const distance = tempoDistance(last.bpm, track.bpm);
                    const artist = track.artist && track.artist === last.artist
                        ? 1
                        : SHUFFLE_OTHER_ARTIST;

                    return Math.exp(-distance / SHUFFLE_TEMPO_SCALE) * artist *
                        (distance <= reach ? 1 : 1e-6) / Math.sqrt(1 + nearby[index]);
                });

                let pick = Math.random() * weights.reduce((sum, weight) => sum + weight, 0);
                let k = 0;

                while (k < weights.length - 1 && pick >= weights[k]) {
                    pick -= weights[k++];
                }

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

        return (best || []).map(index => mixable[index].id).concat(others.map(track => track.id));
    };

    return { shuffleForMixing };
})();
