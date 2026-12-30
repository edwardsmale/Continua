/**
 * The Analysis window's waveform, close up, which is scrolled to zoom and dragged to move, and its
 * line of details.
 */
Continua.AnalysisWindowWaveform = (view) => {

    "use strict";

    const { h } = Continua.Elements;
    const { formatTime, trackLabel } = Continua.Formatting;

    const summary = h("div", { class: "continua-analysis__summary" });
    const canvas = h(
        "canvas",
        {
            class: "continua-analysis__canvas",
            title: "Scroll to zoom, drag to move, click to put the cursor"
        });
    const canvasLines = Continua.WaveformLines.createLineLayer();

    const draw = () => {

        const { context, width, height } = Continua.Waveform.prepareCanvas(canvas);
        const state = Continua.Player.getState();
        const playhead = state.current?.trackId === view.trackId ? state.current.position : null;

        canvasLines.show([Continua.Waveform.drawWaveform(
            context,
            width,
            view.working,
            {
                from: view.from,
                to: view.to,
                playhead,
                cursor: view.cursor,
                lane: { top: 0, height },
                labels: true
            })]);

        const beats = view.working.beats;

        summary.innerHTML = "";
        summary.append(...[
            h("strong", {}, trackLabel(view.track)),
            h(
                "span",
                {},
                view.working.bpm ? view.working.bpm.toFixed(4) + " BPM" : "No tempo found"),
            h("span", {}, beats.length + " beats"),
            h(
                "span",
                {},
                "mix-in " + (view.working.mixIn
                    ? formatTime(view.working.mixIn.time) + " (" + view.working.mixIn.beats +
                        " beats)"
                    : "none")),
            h(
                "span",
                {},
                "mix-out " + (view.working.mixOut
                    ? formatTime(view.working.mixOut.time) + " (" + view.working.mixOut.beats +
                        " beats)"
                    : "none")),
            view.working.corrected
                ? h("span", { class: "continua-analysis__corrected" }, "corrected by hand")
                : null,
            view.working.failure
                ? h("span", { class: "continua-analysis__failure" }, view.working.failure)
                : null,
            ...(view.working.warnings || [])
                .map(warning => h("span", { class: "continua-analysis__warning" }, warning))
        ].filter(Boolean));
    };

    // Zooming about the pointer, and dragging to move the view.
    canvas.addEventListener(
        "wheel",
        (event) => {

            event.preventDefault();

            const rect = canvas.getBoundingClientRect();
            const at = view.from + (event.clientX - rect.left) / rect.width * (view.to - view.from);
            const factor = event.deltaY > 0 ? 1.25 : 0.8;
            const span =
                Math.max(1, Math.min(view.working.duration, (view.to - view.from) * factor));

            view.from = Math.max(0, at - (at - view.from) * span / (view.to - view.from));
            view.to = Math.min(view.working.duration, view.from + span);
            view.from = Math.max(0, view.to - span);
            draw();
        },
        { passive: false });

    // A click on a downbeat's line, or as good as, puts the cursor on it, so that it's clear
    // whether it's one of those from the cursor on.
    const toDownbeat = (time, tolerance) => {

        const isOnIt = (downbeat) => Math.abs(downbeat - time) <= Math.min(tolerance, 0.1);

        return Continua.Downbeats.getTimes(view.working).find(isOnIt) ?? time;
    };

    let drag = null;

    canvas.addEventListener("pointerdown", (event) => {

        // The right button is for the menu.
        if (event.button !== 0) return;

        drag = { x: event.clientX, from: view.from, to: view.to, moved: false };
        canvas.setPointerCapture(event.pointerId);
    });

    canvas.addEventListener("pointermove", (event) => {

        if (!drag) return;

        const rect = canvas.getBoundingClientRect();

        const shift = (drag.x - event.clientX) / rect.width * (drag.to - drag.from);

        if (Math.abs(drag.x - event.clientX) > 3) drag.moved = true;

        if (drag.moved) {

            const span = drag.to - drag.from;

            view.from = Math.max(0, Math.min(view.working.duration - span, drag.from + shift));
            view.to = view.from + span;
            draw();
        }
    });

    canvas.addEventListener("pointerup", (event) => {

        if (drag && !drag.moved) {

            const rect = canvas.getBoundingClientRect();

            view.cursor = toDownbeat(
                view.from + (event.clientX - rect.left) / rect.width * (view.to - view.from),
                3 * (view.to - view.from) / rect.width);

            // Even one that puts it where it was: what's before it now is left alone.
            view.fromCursor = null;

            if (view.playback.isThisTrackPlaying()) Continua.Player.seek(view.cursor);

            draw();
        }

        drag = null;
    });

    // Follows the playhead while this track plays.
    let isOpen = true;

    const follow = () => {

        if (!isOpen || !canvas.isConnected) return;

        const state = Continua.Player.getState();

        if (state.isPlaying && state.current?.trackId === view.trackId) {

            const position = state.current.position;
            const span = view.to - view.from;

            if (position > view.to - span * 0.1 || position < view.from) {

                view.from = Math.max(
                    0,
                    Math.min(view.working.duration - span, position - span * 0.1));
                view.to = view.from + span;
            }

            draw();
        }

        requestAnimationFrame(follow);
    };

    requestAnimationFrame(() => { draw(); follow(); });

    new ResizeObserver(() => draw()).observe(canvas);

    Ren.AddContextMenuItems(canvas, Continua.WaveformStyle.getMenuItems);

    // Ren removes a window's handlers with it.
    Continua.Events.continuaWaveformHeightChanged.handle(() => draw());
    Continua.Events.continuaDarkModeChanged.handle(() => draw());

    return {
        summary,
        canvas,
        canvasLines,
        draw
    };
};
