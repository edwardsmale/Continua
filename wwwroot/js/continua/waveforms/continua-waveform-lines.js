/**
 * The lines over a waveform, such as its beats and phrases, and its mix points' flags.
 */
Continua.WaveformLines = (() => {

    "use strict";

    const createSvgElement = (tag, className) => {

        const element = document.createElementNS("http://www.w3.org/2000/svg", tag);

        if (className) element.setAttribute("class", className);

        return element;
    };

    // Only when it changes, as they're set many times a second.
    const setAttribute = (element, name, value) => {

        if (element.getAttribute(name) !== String(value)) element.setAttribute(name, value);
    };

    // Adds or removes elements at the end of a parent, for it to have as many as there are items,
    // and updates each from its item.
    const syncChildren = (parent, items, create, update) => {

        while (parent.childElementCount > items.length) {
            parent.lastElementChild.remove();
        }

        while (parent.childElementCount < items.length) {
            parent.append(create());
        }

        let child = parent.firstElementChild;

        for (const item of items) {

            update(child, item);
            child = child.nextElementSibling;
        }
    };

    // Those of the mix points that aren't the ones used are fainter.
    const getClass = (name, type, isOther) =>
        `${name}--${type}` + (isOther ? ` ${name}--other` : "");

    /**
     * Creates the SVG that goes over a waveform's canvas, with its lines and the mix points' flags,
     * which Continua.WaveformStyle's stylesheet styles.  The waveform itself is too much to redraw
     * as SVG on every frame.  Its show function takes the lanes' lines, as drawWaveform returns
     * them.
     */
    const createLineLayer = () => {

        const element = createSvgElement("svg", "continua-lines");

        element.setAttribute("aria-hidden", "true");

        // A lane is an SVG of its own, for its lines' heights to be fractions of.
        const createLane = () => {

            const lane = createSvgElement("svg");

            lane.append(createSvgElement("g"), createSvgElement("g"));

            return lane;
        };

        const createFlag = () => {

            const flag = createSvgElement("g");

            flag.append(createSvgElement("rect"), createSvgElement("text"));

            return flag;
        };

        const updateLane = (lane, { top, height, beatSpacing, lines, flags }) => {

            setAttribute(lane, "y", top);
            setAttribute(lane, "height", height);
            setAttribute(
                lane,
                "style",
                `--continua-beat-room: ${(beatSpacing / 2).toFixed(1)}px; ` +
                `--continua-downbeat-room: ${(beatSpacing * 2).toFixed(1)}px`);

            syncChildren(
                lane.firstElementChild,
                lines,
                () => createSvgElement("rect"),
                (line, { type, isOther, x }) => {

                    setAttribute(line, "class", getClass("continua-line", type, isOther));
                    setAttribute(line, "x", Math.round(x));
                });

            syncChildren(
                lane.lastElementChild,
                flags,
                createFlag,
                (flag, { type, isOther, text, x, width }) => {

                    const [box, label] = flag.children;

                    setAttribute(flag, "class", getClass("continua-flag", type, isOther));
                    setAttribute(box, "x", x);
                    setAttribute(box, "y", height - 14);
                    setAttribute(box, "width", width);
                    setAttribute(box, "height", 14);
                    setAttribute(label, "x", x + 3);
                    setAttribute(label, "y", height - 4);

                    if (label.textContent !== text) label.textContent = text;
                });
        };

        return { element, show: (lanes) => syncChildren(element, lanes, createLane, updateLane) };
    };

    return { createLineLayer };
})();
