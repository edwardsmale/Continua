/**
 * The handle that makes the player's waveforms taller or shorter.
 */
Continua.NowPlayingResizing = (nowPlaying) => {

    "use strict";

    const { h } = Continua.Elements;

    // Dragged (or moved with the arrow keys) to make the waveforms taller or shorter.
    const resizeHandle = h(
        "div",
        {
            class: "continua-now-playing__resize",
            role: "separator",
            "aria-orientation": "horizontal",
            "aria-label": "Waveform height",
            title: "Drag to make the waveforms taller or shorter",
            tabindex: "0"
        });

    // The close-up's height, in pixels; the overview is a little over half of it.
    const MIN_DETAIL_HEIGHT = 60;
    const DEFAULT_DETAIL_HEIGHT = 88;

    // Where the height is kept: in localStorage, not Continua's store, as that can only be read
    // after the page is first drawn, and the page would then move as the height changed.
    const DETAIL_HEIGHT_KEY = "continua-waveform-height";

    let detailHeight = DEFAULT_DETAIL_HEIGHT;

    const setDetailHeight = (height, save) => {

        // The library below keeps at least a third of the window.
        const maxHeight = Math.max(MIN_DETAIL_HEIGHT, window.innerHeight * 0.45);

        detailHeight = Math.round(Math.max(MIN_DETAIL_HEIGHT, Math.min(maxHeight, height)));
        nowPlaying.waveforms.detail.style.height = detailHeight + "px";
        nowPlaying.waveforms.overview.style.height = Math.round(Math.max(40, detailHeight * 0.55)) +
            "px";

        if (save) localStorage.setItem(DETAIL_HEIGHT_KEY, detailHeight);

        nowPlaying.waveforms.draw();
    };

    resizeHandle.addEventListener("pointerdown", (event) => {

        event.preventDefault();
        resizeHandle.setPointerCapture(event.pointerId);
        resizeHandle.classList.add("continua-now-playing__resize--dragging");

        const startY = event.clientY;
        const startHeight = detailHeight;

        const move = (moveEvent) =>
            setDetailHeight(startHeight + (moveEvent.clientY - startY) / 1.55, false);

        const up = () => {

            resizeHandle.removeEventListener("pointermove", move);
            resizeHandle.removeEventListener("pointerup", up);
            resizeHandle.removeEventListener("pointercancel", up);
            resizeHandle.classList.remove("continua-now-playing__resize--dragging");
            setDetailHeight(detailHeight, true);
        };

        resizeHandle.addEventListener("pointermove", move);
        resizeHandle.addEventListener("pointerup", up);
        resizeHandle.addEventListener("pointercancel", up);
    });

    resizeHandle.addEventListener("keydown", (event) => {

        const step = event.shiftKey ? 40 : 10;

        if (event.key === "ArrowDown") {
            setDetailHeight(detailHeight + step, true);
        }
        else if (event.key === "ArrowUp") {
            setDetailHeight(detailHeight - step, true);
        }
        else {
            return;
        }

        event.preventDefault();
    });

    // Back to the standard height.
    resizeHandle.addEventListener("dblclick", () => setDetailHeight(DEFAULT_DETAIL_HEIGHT, true));

    const savedDetailHeight = Number(localStorage.getItem(DETAIL_HEIGHT_KEY));

    setDetailHeight(savedDetailHeight || DEFAULT_DETAIL_HEIGHT, false);

    // One saved in Continua's store, where it used to be kept, is moved.
    if (!savedDetailHeight) {

        Continua.Store.getSetting("waveformHeight", null).then(height => {
            if (height) setDetailHeight(height, true);
        });
    }

    return { resizeHandle };
};
