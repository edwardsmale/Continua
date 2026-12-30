/**
 * The player's waveforms: the whole of the playing track, and a close-up of the beats around the
 * playhead (and of the incoming track's, during a mix).
 */
Continua.NowPlayingWaveforms = () => {

    "use strict";

    const { h } = Continua.Elements;

    const overview = h(
        "canvas",
        {
            class: "continua-now-playing__overview",
            title: "Click to go to that point"
        });
    const detail = h("canvas", { class: "continua-now-playing__detail" });
    const overviewLines = Continua.WaveformLines.createLineLayer();
    const detailLines = Continua.WaveformLines.createLineLayer();

    overview.addEventListener("click", (event) => {

        const state = Continua.Player.getState();

        if (!state.current) return;

        const rect = overview.getBoundingClientRect();
        const time = (event.clientX - rect.left) / rect.width * state.current.duration;

        // To the same point in the nearest bar, so the beat goes on unbroken.
        Continua.Player.seek(time, { keepBeat: true });
    });

    const DETAIL_SECONDS = 12;

    const draw = () => {

        const state = Continua.Player.getState();
        const current = state.current;

        {
            const { context, width, height } = Continua.Waveform.prepareCanvas(overview);

            if (current) {
                overviewLines.show([
                    Continua.Waveform.drawWaveform(
                        context,
                        width,
                        current.analysis,
                        {
                            from: 0,
                            to: current.duration,
                            playhead: current.position,
                            lane: { top: 0, height }
                        })
                ]);
            }
            else {

                context.clearRect(0, 0, width, height);
                overviewLines.show([]);
            }
        }

        {
            const { context, width, height } = Continua.Waveform.prepareCanvas(detail);

            context.clearRect(0, 0, width, height);

            const decks = [current, state.incoming].filter(Boolean);

            // During a mix, both tracks, one above the other, each centred on where it's at,
            // and scaled by its rate, so their beats line up.
            detailLines.show(decks.map((deck, k) => {

                const span = DETAIL_SECONDS * (deck.rate || 1);
                const laneHeight = height / decks.length;

                return Continua.Waveform.drawWaveform(
                    context,
                    width,
                    deck.analysis,
                    {
                        from: deck.position - span / 2,
                        to: deck.position + span / 2,
                        playhead: deck.position,
                        lane: {
                            top: k * laneHeight,
                            height: laneHeight - (k < decks.length - 1 ? 2 : 0)
                        },
                        labels: true
                    });
            }));
        }
    };

    for (const canvas of [overview, detail]) {
        Ren.AddContextMenuItems(canvas, Continua.WaveformStyle.getMenuItems);
    }

    return {
        overview,
        detail,
        overviewLines,
        detailLines,
        draw
    };
};
