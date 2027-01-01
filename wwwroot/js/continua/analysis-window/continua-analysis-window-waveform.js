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
            title: "Scroll to zoom, drag to move, click to put the cursor, Shift+click to select " +
                "from the cursor to there"
        });
    const canvasLines = Continua.WaveformLines.createLineLayer();

    // The space shown before the track's start and after its end, or beyond a mix that starts or
    // ends further out, in seconds.
    const PADDING = 4;

    const getLimits = () => {

        const { mixIn, mixOut, duration } = view.working;
        const mixEnd = mixOut
            ? Continua.Downbeats.getBeatTime(view.working, mixOut.beatIndex + mixOut.beats)
            : 0;

        return {
            first: Math.min(0, mixIn?.time ?? 0) - PADDING,
            last: Math.max(duration, mixEnd) + PADDING
        };
    };

    // Shows a span of time, from a time, or as near to that as the limits allow.
    const setView = (from, span) => {

        const { first, last } = getLimits();
        const shown = Math.min(span, last - first);

        view.from = Math.max(first, Math.min(last - shown, from));
        view.to = view.from + shown;
    };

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
                labels: true,
                otherMixPoints: true
            })]);

        // What's beyond the track.
        const toX = (time) => (time - view.from) * width / (view.to - view.from);

        context.fillStyle = "rgba(128, 134, 150, 0.22)";
        context.fillRect(0, 0, Math.max(0, toX(0)), height);
        context.fillRect(
            toX(view.working.duration),
            0,
            Math.max(0, width - toX(view.working.duration)),
            height);

        // The section selected.
        if (view.sectionEnd !== null) {

            context.fillStyle = "rgba(61, 99, 221, 0.25)";
            context.fillRect(
                toX(view.cursor),
                0,
                toX(view.sectionEnd) - toX(view.cursor),
                height);
        }

        view.corrections?.showSection();
        view.mixPoints?.show();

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
            const span = Math.max(1, (view.to - view.from) * factor);

            setView(at - (at - view.from) * span / (view.to - view.from), span);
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

            setView(drag.from + shift, drag.to - drag.from);
            draw();
        }
    });

    canvas.addEventListener("pointerup", (event) => {

        if (drag && !drag.moved) {

            const rect = canvas.getBoundingClientRect();

            const time = Math.max(
                0,
                Math.min(
                    view.working.duration,
                    view.from + (event.clientX - rect.left) / rect.width * (view.to - view.from)));

            // Even one that puts it where it was: what's before it now is left alone.
            view.fromCursor = null;

            if (event.shiftKey) {
                view.corrections.selectTo(time);
            }
            else {

                view.cursor = toDownbeat(time, 3 * (view.to - view.from) / rect.width);
                view.sectionEnd = null;

                if (view.playback.isThisTrackPlaying()) Continua.Player.seek(view.cursor);
            }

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

                setView(position - span * 0.1, span);
            }

            draw();
        }

        requestAnimationFrame(follow);
    };

    setView(-PADDING, view.to - view.from);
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
