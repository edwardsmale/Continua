/**
 * How tall the waveforms are drawn, and the colour, opacity, thickness and height of
 * each type of line over them, chosen from the waveforms' context menu.
 *
 * The lines are SVG, over the waveforms' canvases (see Continua.WaveformLines), styled by a Ren
 * dynamic stylesheet, so that they change at once, as a colour's being picked, without being drawn
 * again.
 */
Continua.WaveformStyle = (() => {

    "use strict";

    const SETTING = "waveformStyle";

    // How much of the height the waveform takes at its loudest, leaving room above and below it for
    // the lines to be seen.
    const WAVE_HEIGHT = 0.6;

    // The types of line, as they are until changed: thickness in pixels, height as a fraction of
    // the waveform's canvas, and light and dark mode's colours and opacities.
    const LINES = {
        beat: {
            text: "Beat lines",
            thickness: 1,
            height: 0.8,
            light: { colour: "#1e2846", opacity: 0.22 },
            dark: { colour: "#dce4ff", opacity: 0.18 }
        },
        downbeat: {
            text: "Downbeat lines",
            thickness: 1,
            height: 1,
            light: { colour: "#1e2846", opacity: 0.55 },
            dark: { colour: "#dce4ff", opacity: 0.45 }
        },
        phrase: {
            text: "Phrase lines",
            thickness: 1.5,
            height: 1,
            light: { colour: "#4d68c4", opacity: 1 },
            dark: { colour: "#5d78d6", opacity: 1 }
        },
        "eight-bar": {
            text: "8-bar phrase lines",
            thickness: 2,
            height: 1,
            light: { colour: "#1d3fa8", opacity: 1 },
            dark: { colour: "#8fa9ff", opacity: 1 }
        },
        "mix-in": {
            text: "Mix-in line",
            thickness: 2,
            height: 1,
            light: { colour: "#23874b", opacity: 1 },
            dark: { colour: "#5cc98a", opacity: 1 }
        },
        "mix-out": {
            text: "Mix-out line",
            thickness: 2,
            height: 1,
            light: { colour: "#c0601a", opacity: 1 },
            dark: { colour: "#e59a52", opacity: 1 }
        },
        playhead: {
            text: "Playhead",
            thickness: 2,
            height: 1,
            light: { colour: "#d62828", opacity: 1 },
            dark: { colour: "#ff5c5c", opacity: 1 }
        },
        cursor: {
            text: "Analysis cursor",
            thickness: 1,
            height: 1,
            light: { colour: "#8a2be2", opacity: 1 },
            dark: { colour: "#c38bff", opacity: 1 }
        }
    };

    const THEMES = ["light", "dark"];

    // The choices offered, as well as the standard one.
    const WAVE_HEIGHTS = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
    const LINE_HEIGHTS = [0.2, 0.4, 0.6, 0.8, 1];
    const THICKNESSES = [1, 1.5, 2, 3, 4, 6];
    const OPACITIES = [0.1, 0.2, 0.3, 0.45, 0.6, 0.8, 1];

    const COLOUR_PICKER_GROUP = "continua-waveform-";

    // What's been changed, by name, such as wave-height, beat-thickness or beat-colour-dark.  The
    // rest are standard.
    let changes = {};

    const getStandard = (name) => {

        if (name === "wave-height") return WAVE_HEIGHT;

        const [, key, property, theme] =
            name.match(/^(.+)-(thickness|height|colour|opacity)(?:-(light|dark))?$/);

        return theme ? LINES[key][theme][property] : LINES[key][property];
    };

    const getValue = (name) => changes[name] ?? getStandard(name);

    const getTheme = () => document.body.classList.contains("continua-dark") ? "dark" : "light";

    /**
     * Gets how much of the height the waveform takes at its loudest, from 0 to 1.
     */
    const getWaveHeight = () => getValue("wave-height");

    // ---- The stylesheet ----

    // Text to go on a colour (#rrggbb): white, or near black on a light one.
    const getTextColour = (colour) => {

        const [red, green, blue] = [1, 3, 5].map(at => parseInt(colour.substring(at, at + 2), 16));

        return 0.299 * red + 0.587 * green + 0.114 * blue > 150 ? "#0f1117" : "#fff";
    };

    // Each line is a rect, its x where it's centred.  Where the lines of a type are close together,
    // they're no thicker than --continua-<type>-room.
    const getShapeRule = (key) => {

        const thickness = getValue(`${key}-thickness`);
        const height = getValue(`${key}-height`) * 100;

        return `.continua-line--${key} { ` +
            `width: min(${thickness}px, var(--continua-${key}-room, 100px)); height: ${height}%; ` +
            `y: ${(100 - height) / 2}%; transform: translateX(-${Math.floor(thickness / 2)}px); }`;
    };

    const getColourRules = (key, theme) => {

        const body = theme === "dark" ? ".continua-body.continua-dark" : ".continua-body";
        const colour = getValue(`${key}-colour-${theme}`);

        return [
            `${body} .continua-line--${key} { fill: ${colour}; ` +
                `fill-opacity: ${getValue(`${key}-opacity-${theme}`)}; }`,
            `${body} .continua-flag--${key} { fill: ${colour}; }`,
            `${body} .continua-flag--${key} text { fill: ${getTextColour(colour)}; }`
        ];
    };

    let stylesheet = null;

    const updateStylesheet = () => {

        // Without a GUID, as that would limit its rules to a report's elements.
        stylesheet ??= Ren.DynamicStylesheets.setupDynamicStylesheet(null, "continua-waveform");

        stylesheet.updateIfChanged(Object.keys(LINES).flatMap(key => [
            getShapeRule(key),
            ...THEMES.flatMap(theme => getColourRules(key, theme))
        ]));
    };

    // The waveform itself is in the canvas, so has to be drawn again at a new height.
    const waveHeightChanged = () => Continua.Events.continuaWaveformHeightChanged.notify();

    // ---- Changing them ----

    // Saved once the changes pause, as dragging in the colour picker makes many.
    let saveTimer = null;

    const save = () => {

        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => Continua.Store.setSetting(SETTING, changes), 250);
    };

    const setValue = (name, value) => {

        if (value === getStandard(name)) {
            delete changes[name];
        }
        else {
            changes[name] = value;
        }

        updateStylesheet();
        if (name === "wave-height") waveHeightChanged();
        save();
    };

    const closeColourPickers = () => {

        for (const key of Object.keys(LINES)) {

            for (const theme of THEMES) {
                Ren.Messages.Requests.closeColourPickerWindow.notify(
                    `${COLOUR_PICKER_GROUP}${key}-colour-${theme}`);
            }
        }
    };

    const reset = () => {

        closeColourPickers();
        changes = {};
        updateStylesheet();
        waveHeightChanged();
        save();
    };

    // Each colour as it's picked, while the picker's still open.
    Ren.Messages.Events.colourPicked.handle((group, colour) => {

        if (String(group).startsWith(COLOUR_PICKER_GROUP)) {
            setValue(group.substring(COLOUR_PICKER_GROUP.length), colour);
        }
    });

    /**
     * Puts the standard styles in place, and then those saved.
     */
    const load = async () => {

        updateStylesheet();

        const saved = await Continua.Store.getSetting(SETTING, null);

        if (!saved) return;

        // Anything changed while they were being read is kept.
        changes = { ...saved, ...changes };
        updateStylesheet();
        waveHeightChanged();
    };

    // ---- The menu ----

    const formatPercent = (value) => Math.round(value * 100) + "%";
    const formatPixels = (value) => value + " px";

    // They leave the menu open, so that several can be tried.
    const choices = (name, values, format) => {

        const standard = getStandard(name);

        return [...new Set([...values, standard])].sort((a, b) => a - b).map(value => ({
            text: format(value) + (value === standard ? " (standard)" : ""),
            id: `continua-${name}-${String(value).replace(".", "-")}`,
            ticked: () => getValue(name) === value,
            keepsMenuOpen: true,
            action: () => setValue(name, value)
        }));
    };

    const lineMenuItem = (key) => {

        const theme = getTheme();
        const colourName = `${key}-colour-${theme}`;
        const { text } = LINES[key];

        return {
            section: "Waveform",
            text,
            id: "continua-line-" + key,
            submenu: [
                {
                    text: "Colour...",
                    id: `continua-${key}-colour`,
                    title: `The colour in ${theme} mode`,
                    // Below the player, so as not to cover its waveforms.
                    action: () => Ren.Messages.Requests.colourPickerWindow.notify(
                        COLOUR_PICKER_GROUP + colourName,
                        `${text}: colour (${theme} mode)`,
                        getValue(colourName),
                        document.querySelector(".continua-now-playing"))
                },
                {
                    text: "Opacity",
                    id: `continua-${key}-opacity`,
                    title: `The opacity in ${theme} mode`,
                    submenu: choices(`${key}-opacity-${theme}`, OPACITIES, formatPercent)
                },
                { text: "Thickness", id: `continua-${key}-thickness`, submenu: choices(
                    `${key}-thickness`,
                    THICKNESSES,
                    formatPixels) },
                { text: "Height", id: `continua-${key}-height`, submenu: choices(
                    `${key}-height`,
                    LINE_HEIGHTS,
                    formatPercent) }
            ]
        };
    };

    /**
     * Gets the waveforms' context menu items.
     */
    const getMenuItems = () => [
        {
            section: "Waveform",
            text: "Waveform height",
            id: "continua-wave-height",
            submenu: choices("wave-height", WAVE_HEIGHTS, formatPercent)
        },
        ...Object.keys(LINES).map(lineMenuItem),
        {
            section: "Waveform",
            text: "Reset waveform styles",
            id: "continua-reset-waveform-styles",
            visible: () => Object.keys(changes).length > 0,
            action: reset
        }
    ];

    return { load, getWaveHeight, getMenuItems };
})();
