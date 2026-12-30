/**
 * The mixer's panel, drawn as a two-channel DJ mixer's: a channel fader down each side, the
 * crossfader along the bottom between them, and, in the space they enclose, each channel's filter
 * knob.  A light over each channel fader is lit on the current track's side.  To the left of it all
 * is the limiter's slider, in blue: the further up it is, the more the sound's limited.
 *
 * @param {function} onMove - Called as a control's moved by hand, with its name, its side and its
 *     new value, or null to put it back.
 */
Continua.MixerPanel = (onMove) => {

    "use strict";

    const { h } = Continua.Elements;
    const { HIGH_PASS_OFF } = Continua.Deck;

    // The panel's size, and the places of its parts, in the drawing's units.  The limiter is to the
    // left of 0.
    const LEFT = -58;
    const LIMITER_X = -24;
    const WIDTH = 300;
    const HEIGHT = 156;
    const FADER_X = [34, WIDTH - 34];
    const FADER_TOP = 38;
    const FADER_LENGTH = 96;
    const CROSSFADER_LEFT = 95;
    const CROSSFADER_LENGTH = WIDTH - 2 * CROSSFADER_LEFT;
    const CROSSFADER_Y = 133;
    const KNOB_X = [107, WIDTH - 107];
    const KNOB_Y = 44;
    const LIGHT_Y = 13;

    // A knob turns from 7 o'clock, where the filter's off, to 5 o'clock, at this frequency (Hz).
    const KNOB_TURN = 135;
    const KNOB_MAX = 4000;
    const KNOB_RATIO = KNOB_MAX / HIGH_PASS_OFF;

    // The limiter's threshold (dB) with its slider at the top.  At the bottom it's 0, so that only
    // what's too loud to be played is turned down.
    const LIMITER_MAX = -24;

    // How far, in pixels, a knob's dragged up to turn it all the way.
    const KNOB_DRAG = 130;

    // How long the first frame of a movement's taken to be, in milliseconds.
    const FIRST_FRAME = 16;

    // How far a key press moves a control.
    const KEY_STEP = 0.05;

    // The most a control moves in a second, in lengths of its travel: while a mix is heard, enough
    // to keep up with cuts, and otherwise as a hand would put it back.
    const MIXING_SPEED = 15;
    const RESTING_SPEED = 2;

    // The controls, each with its values from its position (0 to 1), and the other way about.  A
    // filter is turned evenly by octave, as pitch is heard.
    const CONTROLS = [
        { name: "crossfader", side: null, label: "Crossfader" },
        { name: "level", side: 0, label: "Left level" },
        { name: "level", side: 1, label: "Right level" },
        { name: "highPass", side: 0, label: "Left high-pass filter" },
        { name: "highPass", side: 1, label: "Right high-pass filter" },
        { name: "limiter", side: null, label: "Limiter" }
    ];

    const limit = (value) => Math.min(1, Math.max(0, value));

    const toValue = ({ name }, position) => {

        if (name === "highPass") return HIGH_PASS_OFF * KNOB_RATIO ** position;
        if (name === "limiter") return LIMITER_MAX * position;

        return position;
    };

    const toPosition = ({ name, side }, controls) => {

        if (name === "crossfader") return controls.crossfader;
        if (name === "level") return controls.sides[side].level;
        if (name === "limiter") return limit(controls.limiter / LIMITER_MAX);

        return limit(Math.log(controls.sides[side].highPass / HIGH_PASS_OFF) /
            Math.log(KNOB_RATIO));
    };

    const line = (x1, y1, x2, y2, name) =>
        `<line class="continua-mixer__${name}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;

    // A fader's marks: 11, the end and middle ones longer.
    const marks = (draw) => Array.from(
        { length: 11 },
        (_item, i) => draw(i / 10, i % 5 === 0 ? 7 : 4)).join("");

    // What a control's moved by, with whatever's drawn in it.
    const handle = (index, content) =>
        '<g class="continua-mixer__control js-control" role="slider" tabindex="0" ' +
        `aria-label="${CONTROLS[index].label}" aria-valuemin="0" aria-valuemax="100">` +
        `${content}</g>`;

    const drawFader = (x, index) =>
        marks((fraction, length) => {

            const y = FADER_TOP + fraction * FADER_LENGTH;

            return line(x - 18 - length, y, x - 18, y, "mark") +
                line(x + 18, y, x + 18 + length, y, "mark");
        }) +
        line(x, FADER_TOP, x, FADER_TOP + FADER_LENGTH, "slot") +
        handle(
            index,
            `<rect class="continua-mixer__cap" x="${x - 14}" y="-9" width="28" height="18" ` +
            `rx="3"/>${line(x - 14, 0, x + 14, 0, "cap-line")}`);

    const drawCrossfader = () =>
        marks((fraction, length) => {

            const x = CROSSFADER_LEFT + fraction * CROSSFADER_LENGTH;

            return line(x, CROSSFADER_Y - 18 - length, x, CROSSFADER_Y - 18, "mark");
        }) +
        line(
            CROSSFADER_LEFT,
            CROSSFADER_Y,
            CROSSFADER_LEFT + CROSSFADER_LENGTH,
            CROSSFADER_Y,
            "slot") +
        handle(
            0,
            `<rect class="continua-mixer__cap" x="-9" y="${CROSSFADER_Y - 14}" width="18" ` +
            `height="28" rx="3"/>${line(0, CROSSFADER_Y - 14, 0, CROSSFADER_Y + 14, "cap-line")}`);

    const drawKnob = (x, side) =>
        `<g transform="translate(${x} ${KNOB_Y})">` +
        marks((fraction, length) => {

            const angle = (fraction * 2 - 1) * KNOB_TURN;

            return `<g transform="rotate(${angle})">${line(0, -26, 0, -26 - length, "mark")}</g>`;
        }) +
        handle(
            3 + side,
            '<circle class="continua-mixer__cap" r="22"/>' +
            `<circle class="continua-mixer__knob-top" r="15"/>${line(0, -21, 0, -7, "cap-line")}`) +
        '<text class="continua-mixer__label" y="42">HPF</text></g>';

    const drawLimiter = () =>
        '<g class="continua-mixer__limiter">' +
        `<text class="continua-mixer__label" x="${LIMITER_X}" y="17">LIM</text>` +
        `${drawFader(LIMITER_X, 5)}</g>`;

    const drawLight = (x) =>
        `<circle class="continua-mixer__light js-light" cx="${x}" cy="${LIGHT_Y}" r="5.5"/>`;

    const element = h(
        "div",
        {
            class: "continua-mixer",
            role: "group",
            "aria-label": "Mixer",
            html: `<svg class="continua-mixer__panel" ` +
                `viewBox="${LEFT} 0 ${WIDTH - LEFT} ${HEIGHT}">` +
                drawCrossfader() +
                FADER_X.map((x, side) => drawFader(x, 1 + side)).join("") +
                KNOB_X.map(drawKnob).join("") +
                drawLimiter() +
                FADER_X.map(drawLight).join("") +
                "</svg>"
        });

    const svg = element.querySelector("svg");
    const lights = element.querySelectorAll(".js-light");

    const isFader = (index) => ["level", "limiter"].includes(CONTROLS[index].name);

    // In the order they're drawn, which is CONTROLS'.
    const handles = Array.from(element.querySelectorAll(".js-control"));

    // Where the controls should be, where they're shown on the way there, and the index of the one
    // being dragged, if any.
    let wanted = null;
    let shown = null;
    let dragged = null;
    let speed = RESTING_SPEED;
    let isMoving = false;

    // The time of the last frame, or null before the first since they began to move.
    let lastFrame = null;

    const draw = () => {

        handles.forEach((element, i) => {

            const position = shown[i];

            element.setAttribute("aria-valuenow", Math.round(position * 100));

            if (i === 0) {

                const x = CROSSFADER_LEFT + position * CROSSFADER_LENGTH;
                element.setAttribute("transform", `translate(${x} 0)`);
            }
            else if (isFader(i)) {

                const y = FADER_TOP + (1 - position) * FADER_LENGTH;
                element.setAttribute("transform", `translate(0 ${y})`);
            }
            else {
                element.setAttribute("transform", `rotate(${(position * 2 - 1) * KNOB_TURN})`);
            }
        });
    };

    // Moves the controls on towards where they should be, until they're there.  It's timed only by
    // the frames' own times, as a frame's can be from before the call that asked for it, if the
    // page was busy, and the controls would go backwards.
    const frame = (time) => {

        const elapsed = lastFrame === null ? FIRST_FRAME : time - lastFrame;
        const most = elapsed / 1000 * speed;

        lastFrame = time;
        shown = shown.map((position, i) => i === dragged
            ? wanted[i]
            : position + Math.min(most, Math.max(-most, wanted[i] - position)));
        draw();

        if (shown.some((position, i) => position !== wanted[i])) {
            requestAnimationFrame(frame);
        }
        else {

            isMoving = false;
            lastFrame = null;
        }
    };

    /**
     * Shows the controls (see Continua.PlayerMixer's getControls).
     */
    const show = (controls) => {

        wanted = CONTROLS.map(control => toPosition(control, controls));
        speed = controls.isMixing ? MIXING_SPEED : RESTING_SPEED;

        controls.sides.forEach(({ isCurrent }, side) =>
            lights[side].classList.toggle("continua-mixer__light--lit", isCurrent));

        // At once, the first time.
        if (!shown) {

            shown = wanted;
            draw();
        }
        else if (!isMoving) {

            isMoving = true;
            requestAnimationFrame(frame);
        }
    };

    const move = (index, position) => {

        const control = CONTROLS[index];

        onMove(control.name, control.side, toValue(control, limit(position)));
    };

    // How far a control has been dragged, from 0 to 1, by the pointer's movement in pixels.
    const getDragged = (index, dx, dy) => {

        const scale = svg.getScreenCTM().a;

        if (index === 0) return dx / (CROSSFADER_LENGTH * scale);
        if (isFader(index)) return -dy / (FADER_LENGTH * scale);

        return -dy / KNOB_DRAG;
    };

    handles.forEach((element, index) => {

        element.addEventListener("pointerdown", (event) => {

            if (event.button !== 0) return;

            event.preventDefault();
            element.focus({ focusVisible: false, preventScroll: true });
            element.setPointerCapture(event.pointerId);

            const { clientX, clientY } = event;
            const start = shown[index];

            const onPointerMove = (moveEvent) => {

                // Only once it's moved, so that pressing on a control leaves it as it is.
                dragged = index;
                move(
                    index,
                    start + getDragged(
                        index,
                        moveEvent.clientX - clientX,
                        moveEvent.clientY - clientY));
            };

            const onEnd = () => {

                dragged = null;
                element.removeEventListener("pointermove", onPointerMove);
                element.removeEventListener("pointerup", onEnd);
                element.removeEventListener("pointercancel", onEnd);
            };

            element.addEventListener("pointermove", onPointerMove);
            element.addEventListener("pointerup", onEnd);
            element.addEventListener("pointercancel", onEnd);
        });

        element.addEventListener(
            "dblclick",
            () =>
                onMove(CONTROLS[index].name, CONTROLS[index].side, null));

        element.addEventListener("keydown", (event) => {

            const isUp = event.key === "ArrowUp" || event.key === "ArrowRight";

            if (!isUp && event.key !== "ArrowDown" && event.key !== "ArrowLeft") return;

            event.preventDefault();
            move(index, wanted[index] + (isUp ? KEY_STEP : -KEY_STEP));
        });
    });

    return { element, show };
};
