/**
 * The Analysis window's list of the places that the track could be mixed in and out, to hear each.
 */
Continua.AnalysisWindowMixPoints = (view) => {

    "use strict";

    const { h, textButton } = Continua.Elements;
    const { formatTime } = Continua.Formatting;

    const element = h("div", { class: "continua-analysis__controls" });

    const formatPercent = (value) => Math.round(value * 100) + "%";

    // What the music's doing there, as far as it's known: it isn't in older analyses.
    const describe = (point, isPreferred) => [
        "Play from here.  " + (isPreferred ? "The one used" : "Another option") + ", " +
            point.beats / 4 + " bars",
        Number.isFinite(point.energy)
            ? "Energy: louder and fuller than " + formatPercent(point.energy) + " of the track"
            : null,
        Number.isFinite(point.energyAfter)
            ? "Energy after it: " + formatPercent(point.energyAfter)
            : null,
        Number.isFinite(point.lift)
            ? "Lift where it ends: " + point.lift.toFixed(1) + " times the track's usual"
            : null,
        Number.isFinite(point.repetition)
            ? "Repeats itself: " + formatPercent(Math.max(0, point.repetition))
            : null
    ].filter(Boolean).join("\n");

    const createButton = ({ point, isPreferred }) => textButton(
        formatTime(point.time),
        () => view.playback.playFrom(Math.max(0, point.time - 2)),
        isPreferred ? "continua-analysis__preferred" : null,
        describe(point, isPreferred));

    const createGroup = (label, points) => {

        const group = h(
            "span",
            { class: "continua-analysis__group" },
            h("span", {}, label));

        for (const point of points) {
            group.append(createButton(point));
        }

        if (!points.length) group.append("none");

        return group;
    };

    let shown = null;

    /**
     * Shows them as they are now, if they've changed, as it's called on every frame.
     */
    const show = () => {

        const mixIns = Continua.Downbeats.getMixPoints(view.working, "mixIn");
        const mixOuts = Continua.Downbeats.getMixPoints(view.working, "mixOut");
        const latest = JSON.stringify([mixIns, mixOuts]);

        if (latest === shown) return;

        shown = latest;
        element.replaceChildren(
            createGroup("Mix-ins:", mixIns),
            createGroup("Mix-outs:", mixOuts));
    };

    show();

    return { element, show };
};
