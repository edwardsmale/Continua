/**
 * Continua's page, as Ren visualisations, laid out by Views/Home/Index.cshtml:
 *
 * - ContinuaNowPlaying, the player across the top: the playing track, its buttons (previous,
 *   play/pause, next, mix in the next track now), its waveform, coloured by phrase, with a close-up
 *   of the beats around the playhead (and of the incoming track's, during a mix), the volume, and
 *   the switches for auto-mixing.
 * - ContinuaLibrary, the music library: the folders and playlists down the side, and the tracks,
 *   searchable (by title, artist, album or genre, or by BPM, as 120-128) and sortable, each with
 *   buttons to play it now, mix it in now, play it next, or add it to the end of the queue.
 * - ContinuaQueue, what's playing next, each with the transition into it: a beat-matched mix where
 *   the tracks allow, otherwise an echo, a brake or a fade.
 *
 * And two windows, opened from the player's buttons:
 *
 * - Analysis, a track's waveform close up, with its beats, downbeats, phrases and mix points, to
 *   hear (as clicks over the track) and correct, and to save as a test case.
 * - Test cases, the tracks whose analyses have been checked, run against the analysis as it is
 *   now, to see what it gets right, and exported or imported as a file.
 */
(() => {

    "use strict";

    const Continua = window.Continua;

    // -------------------------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------------------------

    /**
     * Creates an element, with attributes (on* ones as listeners, class as the class name) and
     * children (strings as text).
     */
    const h = (tag, attributes, ...children) => {

        const element = document.createElement(tag);

        for (const [name, value] of Object.entries(attributes || {})) {

            if (value === null || value === undefined || value === false) continue;

            if (name.startsWith("on")) element.addEventListener(name.substring(2).toLowerCase(), value);
            else if (name === "class") element.className = value;
            else if (name === "html") element.innerHTML = value;
            else element.setAttribute(name, value === true ? "" : value);
        }

        for (const child of children.flat()) {

            if (child === null || child === undefined || child === false) continue;

            element.appendChild(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child);
        }

        return element;
    };

    // The icons, as SVG paths on a 24-unit square.
    const ICONS = {
        play: "M7 4.5v15l12.5-7.5z",
        pause: "M6 4.5h4v15H6zM14 4.5h4v15h-4z",
        previous: "M6 5h2.5v14H6zM20 5v14L9.5 12z",
        next: "M15.5 5H18v14h-2.5zM4 5v14l10.5-7z",
        mixNow: "M2.5 5.5v13l9.5-6.5zM12 5.5v13l9.5-6.5z",
        // The logo's rings, fewer and in one colour.
        rings: "M21.2 8A10 10 0 0 1 9.2 21.6M2.8 16A10 10 0 0 1 14.8 2.4M18 10.1A6.3 6.3 0 0 1 10.9 18.2M6 13.9A6.3 6.3 0 0 1 13.1 5.8M14.7 11.8A2.7 2.7 0 0 1 12.2 14.7M9.3 12.2A2.7 2.7 0 0 1 11.8 9.3",
        queueEnd: "M3 6h12M3 11h12M3 16h7M17 13v8M13 17h8",
        queueNext: "M3 8h7M3 13h12M3 18h12M17 2v8M13.5 5.5 17 2l3.5 3.5",
        remove: "M6 6l12 12M18 6 6 18",
        folder: "M3 6.5A1.5 1.5 0 0 1 4.5 5h5l2 2h8A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5zM12 10v6M9 13h6",
        playlistAdd: "M3 6h12M3 11h12M3 16h8M17 12v8M13 16h8",
        shuffle: "M3 7h3.5c4 0 6 10 10 10H21M3 17h3.5c1.6 0 2.8-1.6 3.9-3.6M13.6 9.6C14.7 8 15.6 7 16.5 7H21M18 4l3 3-3 3M18 14l3 3-3 3",
        save: "M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7",
        clear: "M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14",
        analysis: "M2 12h2l2-6 3 12 3-15 3 15 3-9 2 3h2",
        tests: "M9 3h6M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3M7 15h10",
        volume: "M4 9.5h4l5-4.5v14l-5-4.5H4zM16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12",
        up: "M12 5v14M6 11l6-6 6 6",
        down: "M12 19V5M6 13l6 6 6-6",
        reconnect: "M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4",
        stop: "M6 6h12v12H6z",
        left: "M15 5l-7 7 7 7",
        right: "M9 5l7 7-7 7",
        edit: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"
    };

    const FILLED_ICONS = ["play", "pause", "previous", "next", "stop", "mixNow"];

    const icon = (name) => {

        const filled = FILLED_ICONS.includes(name);

        return `<svg class="continua-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}" ${filled ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'}/></svg>`;
    };

    /**
     * An icon button, with its tooltip (and its label for screen readers).
     */
    const iconButton = (name, title, onClick, extraClass) => h("button", {
        type: "button",
        class: "continua-icon-button" + (extraClass ? " " + extraClass : ""),
        title,
        "aria-label": title,
        html: icon(name),
        onClick: (event) => {

            event.stopPropagation();
            onClick(event);
        }
    });

    /**
     * Makes an icon button a pause button while playing, or else a play button.  Only when it changes, as
     * this may be called several times a second: replacing the icon between the mouse going down on it and
     * coming up would lose the click.
     */
    const showPlayOrPause = (button, isPlaying) => {

        const title = isPlaying ? "Pause" : "Play";

        if (button.title === title) return;

        button.innerHTML = icon(isPlaying ? "pause" : "play");
        button.title = title;
        button.setAttribute("aria-label", title);
    };

    const textButton = (text, onClick, extraClass, title) => h("button", {
        type: "button",
        class: "continua-button" + (extraClass ? " " + extraClass : ""),
        title,
        onClick
    }, text);

    const formatTime = (seconds) => {

        if (seconds === null || seconds === undefined || !isFinite(seconds)) return "";

        seconds = Math.max(0, seconds);

        const minutes = Math.floor(seconds / 60);
        const remainder = Math.floor(seconds % 60);

        return minutes + ":" + String(remainder).padStart(2, "0");
    };

    const formatBpm = (bpm, places) => bpm ? bpm.toFixed(places ?? 2) : "";

    const trackLabel = (track) => track ? (track.title || "Untitled") + (track.artist ? " · " + track.artist : "") : "";

    const TRANSITION_NAMES = {
        beatmix: "Beat-matched mix",
        echo: "Echo out",
        brake: "Brake",
        fade: "Fade",
        skip: "Crossfade",
        preparing: "Preparing the mix…"
    };

    const showError = (error) => Ren.PopupErrorMessage(Ren.HtmlUtils.escapeHtml(error?.message || String(error)), { title: "Continua" });

    // -------------------------------------------------------------------------------------------
    // Waveforms
    // -------------------------------------------------------------------------------------------

    // The waveforms' colours, light and dark (as continua.css's, with continua-dark on the body).  Their
    // lines' are Continua.WaveformStyle's.
    const PALETTES = {
        light: {
            background: "#f4f5f8", noAnalysis: "#9aa1b1", phrases: ["#eef1f9", "#e4e9f7"],
            mixIn: "rgba(46, 160, 90, 0.16)", mixOut: "rgba(230, 120, 30, 0.18)",
            wave: (low, mid, high) => [40 + 150 * high, 70 + 110 * mid + 40 * high, 150 + 90 * low],
            label: "#1d3fa8"
        },
        dark: {
            background: "#12151d", noAnalysis: "#737a8c", phrases: ["#171b26", "#1e2333"],
            mixIn: "rgba(70, 200, 120, 0.14)", mixOut: "rgba(240, 140, 50, 0.16)",
            wave: (low, mid, high) => [70 + 160 * high, 110 + 110 * mid + 30 * high, 190 + 65 * low],
            label: "#8fa9ff"
        }
    };

    const isDarkMode = () => document.body.classList.contains("continua-dark");

    const getPalette = () => isDarkMode() ? PALETTES.dark : PALETTES.light;

    const createSvgElement = (tag, className) => {

        const element = document.createElementNS("http://www.w3.org/2000/svg", tag);

        if (className) element.setAttribute("class", className);

        return element;
    };

    // Only when it changes, as they're set many times a second.
    const setAttribute = (element, name, value) => {

        if (element.getAttribute(name) !== String(value)) element.setAttribute(name, value);
    };

    // Adds or removes elements at the end of a parent, for it to have as many as there are items, and updates
    // each from its item.
    const syncChildren = (parent, items, create, update) => {

        while (parent.childElementCount > items.length) parent.lastElementChild.remove();
        while (parent.childElementCount < items.length) parent.append(create());

        let child = parent.firstElementChild;

        for (const item of items) {

            update(child, item);
            child = child.nextElementSibling;
        }
    };

    /**
     * Creates the SVG that goes over a waveform's canvas, with its lines and the mix points' flags, which
     * Continua.WaveformStyle's stylesheet styles.  The waveform itself is too much to redraw as SVG on every
     * frame.  Its show function takes the lanes' lines, as drawWaveform returns them.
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
            setAttribute(lane, "style", `--continua-beat-room: ${(beatSpacing / 2).toFixed(1)}px; --continua-downbeat-room: ${(beatSpacing * 2).toFixed(1)}px`);

            syncChildren(lane.firstElementChild, lines, () => createSvgElement("rect"), (line, { type, x }) => {

                setAttribute(line, "class", "continua-line--" + type);
                setAttribute(line, "x", Math.round(x));
            });

            syncChildren(lane.lastElementChild, flags, createFlag, (flag, { type, text, x, width }) => {

                const [box, label] = flag.children;

                setAttribute(flag, "class", "continua-flag--" + type);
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

    /**
     * Draws a track's waveform, from its analysis, between two times (seconds into it), with the
     * phrases as bands of colour behind it (the mix-in and mix-out tinted).
     *
     * Returns the lines to show over it (see createLineLayer): its beats, downbeats and phrase starts, where
     * there's room, its mix points, and the times marked.
     *
     * @param {object} options - from and to, the times shown; playhead, a time to mark; cursor,
     *   another; lane, { top, height } in the canvas's pixels (the whole of it by default); dim, to
     *   draw it paler; labels, to number the bars.
     */
    const drawWaveform = (context, width, analysis, options) => {

        const top = options.lane?.top ?? 0;
        const height = options.lane?.height ?? context.canvas.height / (window.devicePixelRatio || 1);
        const from = options.from;
        const to = options.to;
        const palette = getPalette();
        const scale = width / (to - from);
        const x = (time) => (time - from) * scale;
        const lines = [];
        const flags = [];

        context.save();
        context.beginPath();
        context.rect(0, top, width, height);
        context.clip();

        context.fillStyle = palette.background;
        context.fillRect(0, top, width, height);

        if (!analysis) {

            context.fillStyle = palette.noAnalysis;
            context.font = "12px sans-serif";
            context.fillText("Not analysed yet", 8, top + height / 2 + 4);
            context.restore();

            return { top, height, beatSpacing: 0, lines, flags };
        }

        const beats = analysis.beats || [];
        const phraseStarts = analysis.phraseStarts || [];
        const eightBar = new Set(analysis.eightBarStarts || []);
        const beatAt = (index) => beats[index] ?? (index >= beats.length ? analysis.duration : 0);

        // The phrases, alternately shaded.
        phraseStarts.forEach((index, k) => {

            const start = beatAt(index);
            const stop = k + 1 < phraseStarts.length ? beatAt(phraseStarts[k + 1]) : beatAt(beats.length - 1);

            if (stop < from || start > to) return;

            context.fillStyle = palette.phrases[k % 2];
            context.fillRect(x(start), top, x(stop) - x(start), height);
        });

        // The mix points' spans.
        const tint = (point, colour) => {

            if (!point) return;

            const start = point.time;
            const stop = beatAt(point.beatIndex + point.beats);

            context.fillStyle = colour;
            context.fillRect(x(start), top, x(stop) - x(start), height);
        };

        tint(analysis.mixIn, palette.mixIn);
        tint(analysis.mixOut, palette.mixOut);

        // The waveform, coloured by how much of it is bass (blue), middle (teal) and treble (pale).
        const overview = analysis.overview;

        if (overview) {

            const waveHeight = Continua.WaveformStyle.getWaveHeight();
            const rate = analysis.overviewRate;
            const columns = overview.length / 4;
            const middle = top + height / 2;
            const step = Math.max(1, Math.floor(rate / scale));

            for (let px = 0; px < width; px++) {

                const column = Math.floor((from + px / scale) * rate);

                if (column < 0 || column >= columns) continue;

                let peak = 0;
                let low = 0;
                let mid = 0;
                let high = 0;
                let count = 0;

                for (let c = column; c < Math.min(columns, column + step); c++) {

                    peak = Math.max(peak, overview[c * 4]);
                    low += overview[c * 4 + 1];
                    mid += overview[c * 4 + 2];
                    high += overview[c * 4 + 3];
                    count++;
                }

                low /= count * 255;
                mid /= count * 255;
                high /= count * 255;

                const amplitude = peak / 255 * height / 2 * waveHeight;
                const [red, green, blue] = palette.wave(low, mid, high).map(value => Math.round(Math.min(255, value)));

                context.fillStyle = options.dim ? `rgba(${red}, ${green}, ${blue}, 0.45)` : `rgb(${red}, ${green}, ${blue})`;
                context.fillRect(px, middle - amplitude, 1, amplitude * 2 || 1);
            }
        }

        // The beats, downbeats and phrase starts, where they're far enough apart to see.
        const beatSpacing = beats.length > 1 ? scale * (beats[beats.length - 1] - beats[0]) / (beats.length - 1) : 0;
        const downbeats = new Set(Continua.Downbeats.getIndexes(analysis));
        const phraseSet = new Set(phraseStarts);

        // The number of the bar the beat is in.
        let bar = 0;

        for (let index = 0; index < beats.length; index++) {

            const time = beats[index];
            const isDownbeat = downbeats.has(index);

            if (isDownbeat) bar++;

            if (time < from || time > to) continue;

            const isPhrase = phraseSet.has(index);

            if (isPhrase) {

                lines.push({ type: eightBar.has(index) ? "eight-bar" : "phrase", x: x(time) });

                if (options.labels) {

                    context.fillStyle = palette.label;
                    context.font = "10px sans-serif";
                    context.fillText("bar " + bar, x(time) + 3, top + 11);
                }
            }
            else if (isDownbeat && beatSpacing * 4 >= 6) {

                lines.push({ type: "downbeat", x: x(time) });
            }
            else if (beatSpacing >= 6) {

                lines.push({ type: "beat", x: x(time) });
            }
        }

        // The mix points' flags.
        const flag = (point, text, type) => {

            if (!point || point.time < from || point.time > to) return;

            // As continua.css's for the flags.
            context.font = "bold 10px sans-serif";

            lines.push({ type, x: x(point.time) });
            flags.push({ type, text, x: x(point.time), width: context.measureText(text).width + 6 });
        };

        flag(analysis.mixIn, "MIX IN", "mix-in");
        flag(analysis.mixOut, "MIX OUT", "mix-out");

        const marker = (time, type) => {

            if (time === null || time === undefined || time < from || time > to) return;

            lines.push({ type, x: x(time) });
        };

        marker(options.cursor, "cursor");
        marker(options.playhead, "playhead");

        context.restore();

        return { top, height, beatSpacing, lines, flags };
    };

    /**
     * Sizes a canvas to its element's size at the screen's pixel density, returning its context
     * scaled to CSS pixels, and its width and height in them.
     */
    const prepareCanvas = (canvas) => {

        const ratio = window.devicePixelRatio || 1;
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;

        if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {

            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);
        }

        const context = canvas.getContext("2d");

        context.setTransform(ratio, 0, 0, ratio, 0, 0);

        return { context, width, height };
    };

    // -------------------------------------------------------------------------------------------
    // Now playing
    // -------------------------------------------------------------------------------------------

    const createNowPlaying = () => {

        const element = h("section", { class: "continua-now-playing", "aria-label": "Now playing" });

        const playButton = iconButton("play", "Play", () => Continua.Player.togglePause(), "continua-icon-button--filled continua-icon-button--large");
        const mixButton = iconButton("mixNow", "Mix in the next track now", () => {

            const queue = Continua.Player.getState().queue;

            if (queue.length) Continua.Player.mixNow(queue[0]).catch(showError);
        });

        const title = h("div", { class: "continua-now-playing__title" });
        const subtitle = h("div", { class: "continua-now-playing__subtitle" });
        const nextLine = h("div", { class: "continua-now-playing__next" });
        const time = h("div", { class: "continua-now-playing__time" });
        const tempo = h("div", { class: "continua-now-playing__tempo", title: "The tempo it's playing at" });

        const autoMixButton = textButton("Auto-mix", () => Continua.Player.setAutoMix(!Continua.Player.getState().autoMix), "continua-toggle",
            "Beat-match each track into the next where they can be mixed");

        const volume = h("input", {
            type: "range", min: "0", max: "1", step: "0.01", class: "continua-volume", title: "Volume", "aria-label": "Volume",
            onInput: () => Continua.Player.setVolume(+volume.value)
        });

        // Dark mode, a Ren toggle switch, kept in the browser, and following the computer's own
        // setting until it's chosen.  Ren's switch answers clicks only, so it's given the role and
        // keys of a switch here.
        const darkModeSwitch = Ren.ToggleSwitch.create(false);

        const setDarkMode = (dark, save) => {

            document.body.classList.toggle("continua-dark", dark);
            darkModeSwitch.setValue(dark);
            darkModeSwitch.element.setAttribute("aria-checked", dark ? "true" : "false");

            if (save) Continua.Store.setSetting("darkMode", dark);

            Continua.Events.continuaDarkModeChanged.notify();
            Ren.Messages.Events.themeChanged.notify();
        };

        darkModeSwitch.onClick(() => setDarkMode(!isDarkMode(), true));

        darkModeSwitch.element.setAttribute("role", "switch");
        darkModeSwitch.element.setAttribute("tabindex", "0");
        darkModeSwitch.element.setAttribute("aria-labelledby", "continua-dark-mode-label");
        darkModeSwitch.element.addEventListener("keydown", (event) => {

            if (event.key !== " " && event.key !== "Enter") return;

            event.preventDefault();
            setDarkMode(!isDarkMode(), true);
        });

        const darkModeControl = h("span", { class: "continua-dark-mode", title: "Dark mode" },
            h("span", { id: "continua-dark-mode-label", class: "continua-dark-mode__label" }, "Dark"),
            darkModeSwitch.element);

        Continua.Store.getSetting("darkMode", null).then(dark =>
            setDarkMode(dark === null ? window.matchMedia("(prefers-color-scheme: dark)").matches : dark, false));

        Continua.WaveformStyle.load().catch(showError);

        const overview = h("canvas", { class: "continua-now-playing__overview", title: "Click to go to that point" });
        const detail = h("canvas", { class: "continua-now-playing__detail" });
        const overviewLines = createLineLayer();
        const detailLines = createLineLayer();

        // Dragged (or moved with the arrow keys) to make the waveforms taller or shorter.
        const resizeHandle = h("div", {
            class: "continua-now-playing__resize",
            role: "separator",
            "aria-orientation": "horizontal",
            "aria-label": "Waveform height",
            title: "Drag to make the waveforms taller or shorter",
            tabindex: "0"
        });

        // The name is from the logo's file, in the text's colour, for dark mode.
        const logo = h("div", {
            class: "continua-logo", role: "img", "aria-label": "Continua",
            html: '<img class="continua-logo__rings" src="images/continua-icon.svg" alt="">' +
                '<svg class="continua-logo__name" aria-hidden="true"><use href="images/continua-logo.svg#continua-name"/></svg>'
        });

        element.append(
            h("div", { class: "continua-now-playing__bar" },
                logo,
                h("div", { class: "continua-transport" },
                    iconButton("previous", "Previous", () => Continua.Player.previous()),
                    playButton,
                    iconButton("next", "Next", () => Continua.Player.next()),
                    mixButton),
                h("div", { class: "continua-now-playing__track" }, title, subtitle, nextLine),
                h("div", { class: "continua-now-playing__readouts" }, time, tempo),
                h("div", { class: "continua-now-playing__settings" },
                    autoMixButton,
                    iconButton("analysis", "Analysis: see and hear the beats, downbeats and phrases", () => {

                        const state = Continua.Player.getState();

                        if (state.current) Continua.Requests.continuaAnalysisWindow.notify(state.current.trackId);
                        else Ren.PopupErrorMessage("Play a track, or use a track's menu in the library, to see its analysis.", { title: "Analysis" });
                    }),
                    iconButton("tests", "Test cases", () => Continua.Requests.continuaTestCasesWindow.notify()),
                    darkModeControl,
                    h("span", { class: "continua-volume-icon", html: icon("volume") }),
                    volume)),
            h("div", { class: "continua-waveform" }, overview, overviewLines.element),
            h("div", { class: "continua-waveform" }, detail, detailLines.element),
            resizeHandle);

        overview.addEventListener("click", (event) => {

            const state = Continua.Player.getState();

            if (!state.current) return;

            const rect = overview.getBoundingClientRect();
            const time = (event.clientX - rect.left) / rect.width * state.current.duration;

            // To the same point in the nearest bar, so the beat goes on unbroken.
            Continua.Player.seek(time, { keepBeat: true });
        });

        const DETAIL_SECONDS = 12;

        // The close-up's height, in pixels; the overview is a little over half of it.
        const MIN_DETAIL_HEIGHT = 60;
        const DEFAULT_DETAIL_HEIGHT = 88;

        // Where the height is kept: in localStorage, not Continua's store, as that can only be read after the
        // page is first drawn, and the page would then move as the height changed.
        const DETAIL_HEIGHT_KEY = "continua-waveform-height";

        let detailHeight = DEFAULT_DETAIL_HEIGHT;

        const setDetailHeight = (height, save) => {

            // The library below keeps at least a third of the window.
            const maxHeight = Math.max(MIN_DETAIL_HEIGHT, window.innerHeight * 0.45);

            detailHeight = Math.round(Math.max(MIN_DETAIL_HEIGHT, Math.min(maxHeight, height)));
            detail.style.height = detailHeight + "px";
            overview.style.height = Math.round(Math.max(40, detailHeight * 0.55)) + "px";

            if (save) localStorage.setItem(DETAIL_HEIGHT_KEY, detailHeight);

            draw();
        };

        resizeHandle.addEventListener("pointerdown", (event) => {

            event.preventDefault();
            resizeHandle.setPointerCapture(event.pointerId);
            resizeHandle.classList.add("continua-now-playing__resize--dragging");

            const startY = event.clientY;
            const startHeight = detailHeight;

            const move = (moveEvent) => setDetailHeight(startHeight + (moveEvent.clientY - startY) / 1.55, false);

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

            if (event.key === "ArrowDown") setDetailHeight(detailHeight + step, true);
            else if (event.key === "ArrowUp") setDetailHeight(detailHeight - step, true);
            else return;

            event.preventDefault();
        });

        // Back to the standard height.
        resizeHandle.addEventListener("dblclick", () => setDetailHeight(DEFAULT_DETAIL_HEIGHT, true));

        const draw = () => {

            const state = Continua.Player.getState();
            const current = state.current;

            {
                const { context, width, height } = prepareCanvas(overview);

                if (current) {

                    overviewLines.show([drawWaveform(context, width, current.analysis, { from: 0, to: current.duration, playhead: current.position, lane: { top: 0, height } })]);
                }
                else {

                    context.clearRect(0, 0, width, height);
                    overviewLines.show([]);
                }
            }

            {
                const { context, width, height } = prepareCanvas(detail);

                context.clearRect(0, 0, width, height);

                const decks = [current, state.incoming].filter(Boolean);

                // During a mix, both tracks, one above the other, each centred on where it's at,
                // and scaled by its rate, so their beats line up.
                detailLines.show(decks.map((deck, k) => {

                    const span = DETAIL_SECONDS * (deck.rate || 1);
                    const laneHeight = height / decks.length;

                    return drawWaveform(context, width, deck.analysis, {
                        from: deck.position - span / 2,
                        to: deck.position + span / 2,
                        playhead: deck.position,
                        lane: { top: k * laneHeight, height: laneHeight - (k < decks.length - 1 ? 2 : 0) },
                        labels: true
                    });
                }));
            }
        };

        const savedDetailHeight = Number(localStorage.getItem(DETAIL_HEIGHT_KEY));

        setDetailHeight(savedDetailHeight || DEFAULT_DETAIL_HEIGHT, false);

        // One saved in Continua's store, where it used to be kept, is moved.
        if (!savedDetailHeight) {

            Continua.Store.getSetting("waveformHeight", null).then(height => { if (height) setDetailHeight(height, true); });
        }

        const update = () => {

            const state = Continua.Player.getState();
            const track = state.current && Continua.Library.getTrack(state.current.trackId);
            const nextTrack = state.queue.length ? Continua.Library.getTrack(state.queue[0]) : null;

            showPlayOrPause(playButton, state.isPlaying);

            mixButton.disabled = !state.current || !state.queue.length || !!state.plan?.committed;

            title.textContent = track ? track.title || "Untitled" : "Nothing playing";
            subtitle.textContent = track ? [track.artist, track.album].filter(Boolean).join(" · ") : "Choose a track from the library, or add a folder of music.";

            const plan = state.plan;

            if (plan && plan.trackId) {

                const planTrack = Continua.Library.getTrack(plan.trackId);
                const when = plan.committed ? "now" : plan.inSeconds < 3600 ? "in " + formatTime(plan.inSeconds) : "";

                nextLine.textContent = (TRANSITION_NAMES[plan.type] || plan.type) + " into " + trackLabel(planTrack) + (when ? " " + when : "");
            }
            else {

                nextLine.textContent = nextTrack ? "Next: " + trackLabel(nextTrack) : "";
            }

            if (state.current) {

                time.textContent = formatTime(state.current.position) + " / " + formatTime(state.current.duration);

                const change = (state.current.rate - 1) * 100;

                tempo.textContent = state.current.tempo
                    ? formatBpm(state.current.tempo, 2) + " BPM" + (Math.abs(change) >= 0.05 ? " (" + (change > 0 ? "+" : "") + change.toFixed(1) + "%)" : "")
                    : "";
            }
            else {

                time.textContent = "";
                tempo.textContent = "";
            }

            // Shown off while the queue is held (as while test cases are listened to), the setting kept.
            const isAutoMixOn = state.autoMix && !state.isQueueHeld;

            autoMixButton.classList.toggle("continua-toggle--on", isAutoMixOn);
            autoMixButton.setAttribute("aria-pressed", isAutoMixOn ? "true" : "false");
            autoMixButton.disabled = state.isQueueHeld;
            autoMixButton.title = state.isQueueHeld
                ? "While you listen in the Analysis or Test cases window, the player stops at the end of the track (until the window is closed)"
                : "Beat-match each track into the next where they can be mixed";

            if (document.activeElement !== volume) volume.value = state.volume;
        };

        // Redrawn every frame while playing, and a few times a second otherwise.
        let lastText = 0;

        const frame = (timestamp) => {

            const state = Continua.Player.getState();

            if (state.isPlaying || timestamp - lastText > 500) {

                draw();

                if (timestamp - lastText > 200) {

                    update();
                    lastText = timestamp;
                }
            }

            requestAnimationFrame(frame);
        };

        requestAnimationFrame(frame);

        Continua.Events.continuaPlayerChanged.handle(() => { update(); draw(); });
        Continua.Events.continuaTrackAnalysed.handle(() => draw());
        Continua.Events.continuaWaveformHeightChanged.handle(() => draw());
        // The waveforms are redrawn in the new colours.
        Continua.Events.continuaDarkModeChanged.handle(() => draw());

        for (const canvas of [overview, detail]) Ren.AddContextMenuItems(canvas, Continua.WaveformStyle.getMenuItems);

        Ren.AddContextMenuItems(element, () => {

            const state = Continua.Player.getState();

            return [
                { text: "Click on the beats", id: "continua-clicks", ticked: () => state.isClicking, action: () => Continua.Player.setIsClicking(!state.isClicking) },
                { text: "Return to each track's own tempo after mixing", id: "continua-return-tempo", ticked: () => state.returnToOwnTempo, action: () => Continua.Player.setReturnToOwnTempo(!state.returnToOwnTempo) }
            ];
        });

        update();

        return { element };
    };

    // -------------------------------------------------------------------------------------------
    // Library
    // -------------------------------------------------------------------------------------------

    const ROW_HEIGHT = 32;

    const COLUMNS = [
        { key: "title", heading: "Title" },
        { key: "artist", heading: "Artist" },
        { key: "album", heading: "Album" },
        { key: "genre", heading: "Genre" },
        { key: "bpm", heading: "BPM", numeric: true },
        { key: "duration", heading: "Time", numeric: true }
    ];

    const createLibrary = () => {

        const element = h("section", { class: "continua-library", "aria-label": "Library" });

        // What's shown: "all", or a playlist's id.
        let source = "all";
        let sortKey = "artist";
        let sortDescending = false;
        let searchText = "";
        let genre = "";
        let rows = [];
        let selectedId = null;

        // ---- The side: folders and playlists ----

        const sources = h("nav", { class: "continua-sources", "aria-label": "Library and playlists" });
        const folderList = h("div", { class: "continua-folders" });
        const status = h("div", { class: "continua-status", "aria-live": "polite" });
        const backgroundToggle = h("input", {
            type: "checkbox",
            onChange: () => Continua.Analyser.setBackgroundEnabled(backgroundToggle.checked)
        });

        // ---- Exporting and importing the library ----

        const IMPORTED_KEY = "continua-imported";

        const showProgress = (text) => (fraction) => { status.textContent = text + " " + Math.round(fraction * 100) + "%"; };

        const exportLibrary = async () => {

            exportButton.disabled = true;

            try {

                await Continua.LibraryExport.download(showProgress("Exporting the library:"));
                status.textContent = "Library exported";
            }
            finally {

                exportButton.disabled = false;
            }
        };

        const importLibrary = () => {

            const input = h("input", { type: "file", accept: ".gz,.json,application/gzip,application/json" });

            input.addEventListener("change", async () => {

                importButton.disabled = true;

                try {

                    const outcome = await Continua.LibraryImport.importFile(input.files[0], showProgress("Importing the library:"));

                    // Said once the page has loaded again, with what was imported.
                    sessionStorage.setItem(IMPORTED_KEY, "Imported.  New tracks: " + outcome.tracks + ", playlists: " +
                        outcome.playlists + ", test cases: " + outcome.testCases + ".");
                    location.reload();
                }
                catch (error) {

                    importButton.disabled = false;
                    status.textContent = "";
                    showError(error);
                }
            });

            input.click();
        };

        const importedMessage = sessionStorage.getItem(IMPORTED_KEY);

        if (importedMessage) {

            sessionStorage.removeItem(IMPORTED_KEY);
            setTimeout(() => Ren.PopupSuccessMessage(importedMessage), 500);
        }

        const exportButton = textButton("Export…", () => exportLibrary().catch(showError), "",
            "Save the library, playlists, analyses and test cases (not the music) to a file, to import elsewhere");
        const importButton = textButton("Import…", importLibrary, "", "Add a library exported from another browser, computer or site to this one");

        const side = h("div", { class: "continua-library__side" },
            sources,
            h("div", { class: "continua-library__side-buttons" },
                h("button", {
                    type: "button", class: "continua-button continua-button--wide", html: icon("playlistAdd") + "<span>New playlist</span>",
                    onClick: () => newPlaylist([])
                }),
                h("button", {
                    type: "button", class: "continua-button continua-button--wide", html: icon("folder") + "<span>Add music folder</span>",
                    onClick: () => Continua.Library.addFolder().catch(showError)
                })),
            folderList,
            h("div", { class: "continua-library__transfer" }, exportButton, importButton),
            h("label", { class: "continua-background-toggle" }, backgroundToggle, "Analyse in the background"),
            status);

        // ---- The tracks ----

        const search = h("input", {
            type: "search", class: "continua-search", placeholder: "Search: title, artist, album, genre, or a BPM such as 120-128",
            "aria-label": "Search the library",
            onInput: () => { searchText = search.value; refresh(); }
        });

        const genreSelect = h("select", {
            class: "continua-genre", "aria-label": "Genre",
            onChange: () => { genre = genreSelect.value; refresh(); }
        });

        const heading = h("h2", { class: "continua-library__heading" });
        const count = h("span", { class: "continua-library__count" });
        const listActions = h("div", { class: "continua-library__actions" });

        const header = h("div", { class: "continua-row continua-row--header", role: "row" });
        const scroller = h("div", { class: "continua-list", role: "grid", tabindex: "0" });
        const spacer = h("div", { class: "continua-list__spacer" });
        const empty = h("div", { class: "continua-list__empty" });

        scroller.append(spacer, empty);

        const main = h("div", { class: "continua-library__main" },
            h("div", { class: "continua-library__top" }, heading, count, listActions),
            h("div", { class: "continua-library__filters" }, search, genreSelect),
            header,
            scroller);

        element.append(side, main);

        // ---- The side's contents ----

        const newPlaylist = (trackIds) => {

            Ren.CreateTextEditorPopupWindow("New playlist", "Playlist " + (Continua.Playlists.getAll().length + 1), (name) => {

                name = name.replace(/\s+/g, " ").trim();

                if (!name) return;

                Continua.Playlists.create(name, trackIds).then(playlist => { source = playlist.id; refresh(); });
            });
        };

        const renderSources = () => {

            sources.innerHTML = "";

            const item = (key, text, countText, extra) => {

                const button = h("button", {
                    type: "button",
                    class: "continua-source" + (source === key ? " continua-source--selected" : ""),
                    onClick: () => { source = key; refresh(); }
                }, h("span", { class: "continua-source__name" }, text), h("span", { class: "continua-source__count" }, countText));

                // Tracks dropped on a playlist are added to it.
                if (extra?.playlistId) {

                    button.addEventListener("dragover", (event) => { event.preventDefault(); button.classList.add("continua-source--drop"); });
                    button.addEventListener("dragleave", () => button.classList.remove("continua-source--drop"));
                    button.addEventListener("drop", (event) => {

                        event.preventDefault();
                        button.classList.remove("continua-source--drop");

                        const trackId = event.dataTransfer.getData("text/x-continua-track");

                        if (trackId) Continua.Playlists.addTracks(extra.playlistId, [trackId]);
                    });

                    Ren.AddContextMenuItems(button, () => [
                        { text: "Rename playlist...", id: "continua-rename-playlist", action: () => renamePlaylist(extra.playlistId) },
                        { text: "Delete playlist", id: "continua-delete-playlist", action: () => deletePlaylist(extra.playlistId) }
                    ]);
                }

                return button;
            };

            sources.append(
                h("div", { class: "continua-sources__heading" }, "Library"),
                item("all", "All songs", String(Continua.Library.getTracks().length)),
                h("div", { class: "continua-sources__heading" }, "Playlists"));

            const playlists = Continua.Playlists.getAll();

            if (!playlists.length) sources.append(h("div", { class: "continua-sources__none" }, "None yet: make one, or save the queue as one."));

            for (const playlist of playlists) {

                sources.append(item(playlist.id, playlist.name, String(playlist.trackIds.length), { playlistId: playlist.id }));
            }
        };

        const removeFolderButton = (folder) => iconButton("remove", "Take " + folder.name + " out of the library", () => {

            Ren.PopupConfirm("Take " + folder.name + " out of the library?  Its files aren't touched.", "Remove folder", () => Continua.Library.removeFolder(folder.id));
        }, "continua-icon-button--small");

        const renderFolders = () => {

            folderList.innerHTML = "";

            const needing = Continua.Library.getFoldersNeedingPermission();

            if (needing.length) {

                folderList.append(h("button", {
                    type: "button", class: "continua-button continua-button--wide continua-button--attention",
                    html: icon("reconnect") + "<span>Reconnect music folders</span>",
                    title: "The browser needs your permission again to read: " + needing.map(folder => folder.name).join(", "),
                    onClick: () => Continua.Library.reconnect().catch(showError)
                }));
            }

            for (const folder of Continua.Library.getFolders()) {

                if (Continua.Library.isWaitingToBeChosen(folder)) {

                    folderList.append(h("div", { class: "continua-folder" },
                        h("button", {
                            type: "button", class: "continua-button continua-button--wide continua-button--attention",
                            title: "This folder was imported.  Choose it on this computer to play its tracks, which keep their analyses.",
                            onClick: () => Continua.Library.addFolder().catch(showError)
                        }, "Choose " + folder.name + " again"),
                        removeFolderButton(folder)));
                    continue;
                }

                folderList.append(h("div", { class: "continua-folder" },
                    h("span", { class: "continua-folder__name", title: folder.handle ? "Music folder" : "Chosen this visit only: this browser can't keep folders" }, folder.name),
                    iconButton("reconnect", "Read " + folder.name + " again for new tracks", () => Continua.Library.rescan().catch(showError), "continua-icon-button--small"),
                    removeFolderButton(folder)));
            }

            backgroundToggle.checked = Continua.Analyser.isBackgroundAnalysisEnabled();
        };

        const renamePlaylist = (id) => {

            const playlist = Continua.Playlists.get(id);

            if (!playlist) return;

            Ren.CreateTextEditorPopupWindow("Rename playlist", playlist.name, (name) => {

                name = name.replace(/\s+/g, " ").trim();

                if (name) Continua.Playlists.rename(id, name);
            });
        };

        const deletePlaylist = (id) => {

            const playlist = Continua.Playlists.get(id);

            if (!playlist) return;

            Ren.PopupConfirm("Delete the playlist " + playlist.name + "?", "Delete playlist", () => {

                Continua.Playlists.remove(id);

                if (source === id) source = "all";

                refresh();
            });
        };

        // ---- Filtering and sorting ----

        // A search term that's a BPM, or a range of them.
        const parseBpmRange = (text) => {

            const match = /^(\d{2,3}(?:\.\d+)?)(?:\s*-\s*(\d{2,3}(?:\.\d+)?))?$/.exec(text.trim());

            if (!match) return null;

            const low = parseFloat(match[1]);
            const high = match[2] ? parseFloat(match[2]) : null;

            return high === null ? { low: low - 1, high: low + 1 } : { low: Math.min(low, high), high: Math.max(low, high) };
        };

        const bpmOf = (track) => track.bpm || track.tagBpm || null;

        const getRows = () => {

            let list;

            if (source === "all") {

                list = Continua.Library.getTracks().map(track => ({ track }));
            }
            else {

                const playlist = Continua.Playlists.get(source);

                if (!playlist) {

                    source = "all";

                    return getRows();
                }

                // A playlist keeps its order, and may have a track more than once.
                list = playlist.trackIds
                    .map((id, index) => ({ track: Continua.Library.getTrack(id), playlistIndex: index }))
                    .filter(row => row.track);
            }

            const terms = searchText.toLowerCase().split(/\s+/).filter(Boolean);
            const bpmRange = parseBpmRange(searchText);

            list = list.filter(({ track }) => {

                if (genre && (track.genre || "") !== genre) return false;

                if (bpmRange) {

                    const bpm = bpmOf(track);

                    return bpm && bpm >= bpmRange.low && bpm <= bpmRange.high;
                }

                if (!terms.length) return true;

                const text = [track.title, track.artist, track.albumArtist, track.album, track.genre, track.year].join(" ").toLowerCase();

                return terms.every(term => text.includes(term));
            });

            const column = COLUMNS.find(item => item.key === sortKey);

            {

                if (column && (source === "all" || sortChosenForPlaylist)) {

                    const direction = sortDescending ? -1 : 1;
                    const value = (track) => column.key === "bpm" ? bpmOf(track) : track[column.key];

                    list.sort((a, b) => {

                        const x = value(a.track);
                        const y = value(b.track);

                        if (column.numeric) return direction * ((x || 0) - (y || 0));

                        const compared = String(x || "").localeCompare(String(y || ""), undefined, { sensitivity: "base", numeric: true });

                        // Within an artist, by album and then track number.
                        if (compared === 0 && column.key === "artist") {

                            return direction * (String(a.track.album || "").localeCompare(String(b.track.album || "")) ||
                                (a.track.trackNumber || 0) - (b.track.trackNumber || 0));
                        }

                        return direction * compared;
                    });
                }
            }

            return list;
        };

        // A playlist is shown in its own order until a column is clicked.
        let sortChosenForPlaylist = false;

        const renderHeader = () => {

            header.innerHTML = "";

            for (const column of COLUMNS) {

                const isSorted = sortKey === column.key && (source === "all" || sortChosenForPlaylist);

                header.append(h("button", {
                    type: "button",
                    class: "continua-cell continua-cell--" + column.key + " continua-header-cell" + (isSorted ? " continua-header-cell--sorted" : ""),
                    "aria-sort": isSorted ? (sortDescending ? "descending" : "ascending") : null,
                    onClick: () => {

                        if (sortKey === column.key && (source === "all" || sortChosenForPlaylist)) sortDescending = !sortDescending;
                        else { sortKey = column.key; sortDescending = false; }

                        if (source !== "all") sortChosenForPlaylist = true;

                        refresh();
                    }
                }, column.heading, isSorted ? (sortDescending ? " ▾" : " ▴") : ""));
            }

            header.append(h("div", { class: "continua-cell continua-cell--actions" }));
        };

        const renderGenres = () => {

            const genres = Array.from(new Set(Continua.Library.getTracks().map(track => track.genre).filter(Boolean))).sort();
            const chosen = genre;

            genreSelect.innerHTML = "";
            genreSelect.append(h("option", { value: "" }, "All genres"));

            for (const name of genres) genreSelect.append(h("option", { value: name, selected: name === chosen }, name));
        };

        // ---- The rows ----

        // Gets whether the track's tempo can be matched to the playing track's.
        const matchesPlaying = (track) => {

            const state = Continua.Player.getState();
            const tempo = state.current?.tempo;

            if (!tempo || !track.bpm || !track.canMix || track.id === state.current.trackId) return false;

            return [1, 2, 0.5].some(multiple => Math.abs(tempo / (track.bpm * multiple) - 1) <= Continua.Player.MAX_RATE_CHANGE);
        };

        const rowMenu = (row) => () => {

            const track = row.track;
            const items = [
                { text: "Play next", id: "continua-play-next", action: () => Continua.Player.playNext(track.id) },
                { text: "Add to the end of the queue", id: "continua-queue-end", action: () => Continua.Player.addToQueue(track.id) },
                { text: "Analysis...", id: "continua-analysis", action: () => Continua.Requests.continuaAnalysisWindow.notify(track.id) },
                { text: "Analyse again", id: "continua-reanalyse", action: () => Continua.Analyser.reanalyse(track.id).catch(showError) },
                { text: "Add to a new playlist...", id: "continua-new-playlist", action: () => newPlaylist([track.id]) }
            ];

            for (const playlist of Continua.Playlists.getAll()) {

                items.push({ text: "Add to " + playlist.name, id: "continua-add-to-" + playlist.id, action: () => Continua.Playlists.addTracks(playlist.id, [track.id]) });
            }

            if (row.playlistIndex !== undefined) {

                items.push({ text: "Remove from this playlist", id: "continua-remove-from-playlist", action: () => Continua.Playlists.removeTrackAt(source, row.playlistIndex) });
            }

            return items;
        };

        const renderRow = (row, index) => {

            const track = row.track;
            const isAvailable = Continua.Library.isAvailable(track.id);
            const state = Continua.Player.getState();
            const isPlaying = state.current?.trackId === track.id || state.incoming?.trackId === track.id;

            const bpmCell = h("div", { class: "continua-cell continua-cell--bpm" });

            if (track.bpm) {

                bpmCell.textContent = formatBpm(track.bpm, 2);
                bpmCell.title = "Analysed: " + track.bpm.toFixed(4) + " BPM" + (track.canMix ? "" : " (no mix points found)");
            }
            else if (track.tagBpm) {

                bpmCell.append(h("span", { class: "continua-unanalysed", title: "From the file's tag, not yet analysed" }, "~" + Math.round(track.tagBpm)));
            }

            if (matchesPlaying(track)) bpmCell.append(h("span", { class: "continua-match", title: "Can be beat-matched with the playing track" }));

            const actions = h("div", { class: "continua-cell continua-cell--actions" },
                iconButton("play", "Play now", () => Continua.Player.playNow(track.id)),
                iconButton("mixNow", "Mix into the playing track as soon as possible", () => Continua.Player.mixNow(track.id).catch(showError)),
                iconButton("queueNext", "Play next", () => Continua.Player.playNext(track.id)),
                iconButton("queueEnd", "Add to the end of the queue", () => Continua.Player.addToQueue(track.id)));

            if (row.playlistIndex !== undefined) {

                actions.append(iconButton("remove", "Remove from this playlist", () => Continua.Playlists.removeTrackAt(source, row.playlistIndex)));
            }

            const element = h("div", {
                class: "continua-row" + (index % 2 ? " continua-row--odd" : "") + (isAvailable ? "" : " continua-row--unavailable") +
                    (isPlaying ? " continua-row--playing" : "") + (selectedId === track.id ? " continua-row--selected" : ""),
                role: "row",
                draggable: "true",
                style: `top: ${index * ROW_HEIGHT}px`,
                title: isAvailable ? null : "This track's folder isn't connected",
                onClick: () => { selectedId = track.id; renderVisibleRows(true); },
                onDblclick: () => Continua.Player.playNow(track.id),
                onDragstart: (event) => {

                    event.dataTransfer.setData("text/x-continua-track", track.id);
                    event.dataTransfer.effectAllowed = "copy";
                }
            },
                h("div", { class: "continua-cell continua-cell--title" }, track.title || ""),
                h("div", { class: "continua-cell continua-cell--artist" }, track.artist || ""),
                h("div", { class: "continua-cell continua-cell--album" }, track.album || ""),
                h("div", { class: "continua-cell continua-cell--genre" }, track.genre || ""),
                bpmCell,
                h("div", { class: "continua-cell continua-cell--duration" }, formatTime(track.duration)),
                actions);

            Ren.AddContextMenuItems(element, rowMenu(row));

            return element;
        };

        // Only the rows in view are on the page, as a library can have tens of thousands.
        let renderedRange = null;

        const renderVisibleRows = (force) => {

            const first = Math.max(0, Math.floor(scroller.scrollTop / ROW_HEIGHT) - 10);
            const last = Math.min(rows.length, Math.ceil((scroller.scrollTop + scroller.clientHeight) / ROW_HEIGHT) + 10);

            if (!force && renderedRange && renderedRange[0] === first && renderedRange[1] === last) return;

            renderedRange = [first, last];

            scroller.querySelectorAll(".continua-row").forEach(row => row.remove());

            const fragment = document.createDocumentFragment();

            for (let i = first; i < last; i++) fragment.append(renderRow(rows[i], i));

            scroller.append(fragment);
        };

        scroller.addEventListener("scroll", () => renderVisibleRows(false));
        new ResizeObserver(() => renderVisibleRows(false)).observe(scroller);

        // Enter plays the selected track; the arrow keys move the selection.
        scroller.addEventListener("keydown", (event) => {

            const index = rows.findIndex(row => row.track.id === selectedId);

            if (event.key === "Enter" && selectedId) {

                Continua.Player.playNow(selectedId);
            }
            else if (event.key === "ArrowDown" || event.key === "ArrowUp") {

                event.preventDefault();

                const next = Math.max(0, Math.min(rows.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));

                if (rows[next]) {

                    selectedId = rows[next].track.id;

                    const top = next * ROW_HEIGHT;

                    if (top < scroller.scrollTop) scroller.scrollTop = top;
                    else if (top + ROW_HEIGHT > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = top + ROW_HEIGHT - scroller.clientHeight;

                    renderVisibleRows(true);
                }
            }
        });

        const renderTop = () => {

            listActions.innerHTML = "";

            const ids = () => rows.map(row => row.track.id);

            if (source === "all") {

                heading.textContent = "All songs";
            }
            else {

                const playlist = Continua.Playlists.get(source);

                heading.textContent = playlist ? playlist.name : "";

                listActions.append(
                    iconButton("edit", "Rename this playlist", () => renamePlaylist(source)),
                    iconButton("clear", "Delete this playlist", () => deletePlaylist(source)));
            }

            listActions.prepend(
                h("button", { type: "button", class: "continua-button", html: icon("play") + "<span>Play all</span>", onClick: () => Continua.Player.playAll(ids()) }),
                h("button", {
                    type: "button", class: "continua-button", html: icon("shuffle") + "<span>Shuffle</span>",
                    title: "Play these in a random order that mixes well: each track's tempo near the last's",
                    onClick: () => Continua.Player.playAll(Continua.Player.shuffleForMixing(ids()))
                }),
                h("button", {
                    type: "button", class: "continua-button", html: icon("queueEnd") + "<span>Queue all</span>",
                    onClick: () => Continua.Player.addToQueue(ids())
                }));

            count.textContent = rows.length + (rows.length === 1 ? " track" : " tracks");
        };

        const refresh = () => {

            rows = getRows();

            spacer.style.height = rows.length * ROW_HEIGHT + "px";

            if (!Continua.Library.getFolders().length) {

                empty.innerHTML = "";
                empty.append(
                    h("p", {}, "Continua plays the music on this computer.  Add a folder of music to begin."),
                    h("p", {}, "Its files stay here: they're read by your browser, analysed for their beats and phrases, and played, all on this computer."),
                    h("button", {
                        type: "button", class: "continua-button continua-button--primary", html: icon("folder") + "<span>Add music folder</span>",
                        onClick: () => Continua.Library.addFolder().catch(showError)
                    }));

                empty.hidden = false;
            }
            else if (!rows.length) {

                empty.textContent = source === "all" ? "No tracks match." : "This playlist is empty: drag tracks onto its name, or use their menus.";
                empty.hidden = false;
            }
            else {

                empty.hidden = true;
            }

            renderSources();
            renderHeader();
            renderTop();
            renderVisibleRows(true);
        };

        Continua.Events.continuaLibraryChanged.handle(() => { renderGenres(); renderFolders(); refresh(); });
        Continua.Events.continuaPlaylistsChanged.handle(() => refresh());
        Continua.Events.continuaPlayerChanged.handle(() => renderVisibleRows(true));

        Continua.Events.continuaAnalysisProgress.handle((progress) => {

            status.textContent = progress?.text ? progress.text + (progress.fraction !== null && progress.fraction !== undefined ? " " + Math.round(progress.fraction * 100) + "%" : "") : "";
        });

        renderGenres();
        renderFolders();
        refresh();

        // Everything starts once the page's visualisations are in place.
        setTimeout(() => Continua.start(), 0);

        return { element };
    };

    // -------------------------------------------------------------------------------------------
    // Queue
    // -------------------------------------------------------------------------------------------

    const createQueue = () => {

        const element = h("section", { class: "continua-queue", "aria-label": "Queue" });
        const list = h("ol", { class: "continua-queue__list" });

        element.append(
            h("div", { class: "continua-queue__top" },
                h("h2", { class: "continua-queue__heading" }, "Up next"),
                iconButton("shuffle", "Shuffle the queue", () => Continua.Player.shuffleQueue()),
                iconButton("save", "Save the queue as a playlist", () => {

                    const state = Continua.Player.getState();
                    const ids = [state.current?.trackId, ...state.queue].filter(Boolean);

                    if (!ids.length) return;

                    Ren.CreateTextEditorPopupWindow("Save as playlist", "Playlist " + (Continua.Playlists.getAll().length + 1), (name) => {

                        name = name.replace(/\s+/g, " ").trim();

                        if (name) Continua.Playlists.create(name, ids).then(() => Ren.PopupSuccessMessage("Saved as " + Ren.HtmlUtils.escapeHtml(name)));
                    });
                }),
                iconButton("clear", "Clear the queue", () => Continua.Player.clearQueue())),
            list);

        // The analyses of the queued tracks, loaded for the transitions between them.
        const loadAnalyses = async (trackIds) => {

            let loaded = false;

            for (const trackId of trackIds) {

                if (!Continua.Analyser.getCachedAnalysis(trackId) && await Continua.Analyser.getAnalysis(trackId)) loaded = true;
            }

            if (loaded) render();
        };

        const transitionInto = (fromId, toId, index, state) => {

            if (index === 0 && state.plan && state.plan.trackId === toId && state.plan.type !== "preparing") {

                return { type: state.plan.type, text: TRANSITION_NAMES[state.plan.type] };
            }

            const from = fromId && Continua.Analyser.getCachedAnalysis(fromId);
            const to = Continua.Analyser.getCachedAnalysis(toId);

            if (!from || !to) return { type: "unknown", text: "Not analysed yet" };

            if (state.autoMix && !state.isQueueHeld && Continua.Player.canBeatmix(from, to)) return { type: "beatmix", text: TRANSITION_NAMES.beatmix };

            return { type: "fallback", text: from.beats?.length ? "Echo or brake (can't be beat-matched)" : "Fade" };
        };

        let dragIndex = null;

        const render = () => {

            const state = Continua.Player.getState();

            list.innerHTML = "";

            const playing = [state.current, state.incoming].filter(Boolean);

            for (const deck of playing) {

                const track = Continua.Library.getTrack(deck.trackId);

                list.append(h("li", { class: "continua-queue__item continua-queue__item--playing" },
                    h("div", { class: "continua-queue__label" }, deck === state.incoming ? "Mixing in" : "Playing"),
                    h("div", { class: "continua-queue__title" }, track?.title || ""),
                    h("div", { class: "continua-queue__artist" }, track?.artist || "")));
            }

            if (!state.queue.length) {

                list.append(h("li", { class: "continua-queue__none" }, "Nothing queued.  Use a track's buttons to play it next or add it to the end."));
            }

            let previousId = state.incoming?.trackId || state.current?.trackId || null;

            state.queue.forEach((trackId, index) => {

                const track = Continua.Library.getTrack(trackId);
                const transition = transitionInto(previousId, trackId, index, state);

                previousId = trackId;

                const item = h("li", {
                    class: "continua-queue__item",
                    draggable: "true",
                    onDragstart: (event) => { dragIndex = index; event.dataTransfer.effectAllowed = "move"; },
                    onDragover: (event) => { if (dragIndex !== null) { event.preventDefault(); item.classList.add("continua-queue__item--drop"); } },
                    onDragleave: () => item.classList.remove("continua-queue__item--drop"),
                    onDrop: (event) => {

                        event.preventDefault();

                        if (dragIndex !== null && dragIndex !== index) Continua.Player.moveInQueue(dragIndex, index);

                        dragIndex = null;
                    },
                    onDragend: () => { dragIndex = null; }
                },
                    h("div", { class: "continua-queue__transition continua-queue__transition--" + transition.type, html: icon("rings") + "<span>" + Ren.HtmlUtils.escapeHtml(transition.text) + "</span>" }),
                    h("div", { class: "continua-queue__title" }, track?.title || "(not in the library)"),
                    h("div", { class: "continua-queue__artist" }, [track?.artist, track?.bpm ? formatBpm(track.bpm, 1) + " BPM" : ""].filter(Boolean).join(" · ")),
                    h("div", { class: "continua-queue__buttons" },
                        iconButton("play", "Play now", () => { Continua.Player.removeFromQueue(index); Continua.Player.playNow(trackId); }, "continua-icon-button--small"),
                        iconButton("mixNow", "Mix in now", () => Continua.Player.mixNow(trackId).catch(showError), "continua-icon-button--small"),
                        iconButton("up", "Move up", () => Continua.Player.moveInQueue(index, Math.max(0, index - 1)), "continua-icon-button--small"),
                        iconButton("down", "Move down", () => Continua.Player.moveInQueue(index, Math.min(state.queue.length - 1, index + 1)), "continua-icon-button--small"),
                        iconButton("remove", "Take out of the queue", () => Continua.Player.removeFromQueue(index), "continua-icon-button--small")));

                Ren.AddContextMenuItems(item, () => [
                    { text: "Move to the top", id: "continua-queue-top", action: () => Continua.Player.moveInQueue(index, 0) },
                    { text: "Move to the bottom", id: "continua-queue-bottom", action: () => Continua.Player.moveInQueue(index, state.queue.length - 1) },
                    { text: "Analysis...", id: "continua-queue-analysis", action: () => Continua.Requests.continuaAnalysisWindow.notify(trackId) }
                ]);

                list.append(item);
            });

            loadAnalyses([state.current?.trackId, state.incoming?.trackId, ...state.queue].filter(Boolean));
        };

        Continua.Events.continuaQueueChanged.handle(render);
        Continua.Events.continuaPlayerChanged.handle(render);
        Continua.Events.continuaTrackAnalysed.handle(render);
        Continua.Events.continuaLibraryChanged.handle(render);

        render();

        return { element };
    };

    // -------------------------------------------------------------------------------------------
    // Analysis window
    // -------------------------------------------------------------------------------------------

    // Whether the player was clicking on the beats before the Analysis window opened, to go back to when it
    // closes, or null when it isn't open.
    let wasClickingBeforeAnalysis = null;

    const openAnalysis = async (trackId) => {

        const track = Continua.Library.getTrack(trackId);

        if (!track) return;

        let analysis;

        try {

            analysis = await Continua.Analyser.getAnalysis(trackId);

            if (!analysis) {

                Ren.PopupSuccessMessage("Analysing " + Ren.HtmlUtils.escapeHtml(track.title) + "…", { closeWhenFocusLost: true });
                analysis = await Continua.Analyser.ensure(trackId);
            }
        }
        catch (error) {

            showError(error);
            return;
        }

        // Corrections are made to a copy, until saved.
        let working = JSON.parse(JSON.stringify({ ...analysis, overview: null }));

        working.overview = analysis.overview;

        let isChanged = false;

        // The clicks are on when the window opens (but not when it's open already, showing another track, so as
        // to keep what was chosen in it).
        if (wasClickingBeforeAnalysis === null) {

            wasClickingBeforeAnalysis = Continua.Player.getState().isClicking;
            Continua.Player.setIsClicking(true);
        }

        Ren.PopupWindow("continua-analysis-window", (container) => {

            const summary = h("div", { class: "continua-analysis__summary" });
            const canvas = h("canvas", { class: "continua-analysis__canvas", title: "Scroll to zoom, drag to move, click to put the cursor" });
            const canvasLines = createLineLayer();
            const saveButton = textButton("Save corrections", () => save(), "continua-button--primary");

            let from = 0;
            let to = Math.min(working.duration, 30);
            let cursor = working.mixIn?.time ?? 0;

            // The moves being made from the cursor, by pressing the same control several times (see
            // shiftFromCursor), or null.
            let fromCursor = null;

            const isThisTrackPlaying = () => Continua.Player.getState().current?.trackId === trackId;

            const playFrom = (time) => {

                // Nothing follows it automatically meanwhile: the player stops at its end.
                Continua.Player.holdQueue("analysis", true);

                if (isThisTrackPlaying()) {

                    Continua.Player.seek(time);

                    // Asked to play, it does, even if it was paused.
                    if (!Continua.Player.getState().isPlaying) Continua.Player.togglePause();
                }
                else Continua.Player.playNow(trackId, time);
            };

            // Pauses this track, or plays it on from where it was paused, or, if it's not in the player, from
            // the cursor.
            const playPauseButton = iconButton("play", "Play", () => {

                if (isThisTrackPlaying()) Continua.Player.togglePause();
                else playFrom(cursor);
            }, "continua-icon-button--filled");

            const updatePlayPauseButton = () => showPlayOrPause(playPauseButton, isThisTrackPlaying() && Continua.Player.getState().isPlaying);

            updatePlayPauseButton();
            Continua.Events.continuaPlayerChanged.handle(updatePlayPauseButton);

            const clicksBox = h("input", {
                type: "checkbox",
                checked: Continua.Player.getState().isClicking,
                onChange: () => Continua.Player.setIsClicking(clicksBox.checked)
            });

            // It can be changed from the player's menu too.
            Continua.Events.continuaPlayerChanged.handle(() => { clicksBox.checked = Continua.Player.getState().isClicking; });

            const shiftGroup = (label, onLeft, onRight, unit) => h("span", { class: "continua-analysis__shift" },
                h("span", { class: "continua-analysis__shift-label" }, label),
                iconButton("left", label + ": a " + unit + " earlier", onLeft, "continua-icon-button--small"),
                iconButton("right", label + ": a " + unit + " later", onRight, "continua-icon-button--small"));

            // The player's clicks follow the corrections at once, before they're saved.
            const changedNow = () => {

                isChanged = true;
                fromCursor = null;
                saveButton.disabled = false;
                Continua.Player.previewAnalysis(trackId, working);
                draw();
            };

            const shiftPhrases = (bars) => {

                const count = working.beats.length;
                const downbeats = Continua.Downbeats.getIndexes(working);
                const shift = (list) => list.map(index => Continua.Downbeats.moveByBars(downbeats, index, bars)).filter(index => index >= 0 && index < count);

                working.phraseStarts = shift(working.phraseStarts);
                working.eightBarStarts = shift(working.eightBarStarts || []);

                // A phrase start pushed off the start comes back on at the other end of its phrase.
                if (bars > 0 && working.phraseStarts[0] >= 16) working.phraseStarts.unshift(working.phraseStarts[0] - 16);

                changedNow();
            };

            const shiftDownbeats = (beats) => {

                Continua.Downbeats.shiftAll(working, beats);
                changedNow();
            };

            /**
             * Moves things from the cursor on, leaving those before it.  Each press of the same control, until
             * the cursor is next put somewhere, moves what the first did, by one more, from where it was at first:
             * so they're the same ones even once they've been moved past the cursor, and moving them back
             * puts everything back as it was.
             *
             * @param {function} shift - Given the analysis, the first beat from the cursor on, and how far to
             * move by in all.
             */
            const shiftFromCursor = (shift, by) => {

                if (fromCursor?.shift !== shift) {

                    // A beat the cursor is on counts as from it, give or take rounding.
                    const index = working.beats.findIndex(time => time >= cursor - 0.005);

                    if (index === -1) return;

                    const { firstDownbeat, downbeats, phraseStarts, eightBarStarts, mixIn, mixOut } = working;

                    fromCursor = { shift, index, by: 0, before: { firstDownbeat, downbeats, phraseStarts, eightBarStarts, mixIn, mixOut } };
                }

                const moves = fromCursor;

                moves.by += by;
                Object.assign(working, moves.before);
                keepMixPointsOnBeats();
                shift(working, moves.index, moves.by);
                changedNow();
                fromCursor = moves;
            };

            // For a track with an odd bar.  Four beats on, the downbeats are back where they were.
            const moveDownbeats = (analysis, index, beats) => Continua.Downbeats.shiftDownbeatsFrom(analysis, index, beats % 4);

            const shiftDownbeatsFromCursor = (beats) => shiftFromCursor(moveDownbeats, beats);

            // For a track with an extra bar, or a 3 or 5-bar phrase.
            const shiftPhrasesFromCursor = (bars) => shiftFromCursor(Continua.Downbeats.shiftPhrasesFrom, bars);

            const shiftPoint = (key, bars) => {

                const point = working[key];

                if (!point) return;

                point.beatIndex = Math.max(0, Math.min(working.beats.length - 1, Continua.Downbeats.moveByBars(Continua.Downbeats.getIndexes(working), point.beatIndex, bars)));
                point.time = working.beats[point.beatIndex];
                changedNow();
            };

            // The mix points stay on their beats as the beats move.
            const keepMixPointsOnBeats = () => {

                for (const key of ["mixIn", "mixOut"]) {

                    const point = working[key];

                    if (point && working.beats[point.beatIndex] !== undefined) point.time = working.beats[point.beatIndex];
                }
            };

            /**
             * Moves every beat (and the mix points with them) by seconds, as for a track found a
             * little early or late throughout.
             */
            const nudgeBeats = (seconds) => {

                working.beats = working.beats.map(beat => Math.max(0, beat + seconds));
                keepMixPointsOnBeats();
                changedNow();
            };

            const save = async () => {

                try {

                    await Continua.Analyser.saveCorrected(trackId, { ...working });
                    analysis = working;
                    Continua.Player.useSavedAnalysis(trackId, working);
                    isChanged = false;
                    saveButton.disabled = true;
                    Ren.PopupSuccessMessage("Corrections saved");
                }
                catch (error) {

                    showError(error);
                }
            };

            saveButton.disabled = true;

            container.append(
                h("div", { class: "continua-analysis" },
                    summary,
                    h("div", { class: "continua-waveform" }, canvas, canvasLines.element),
                    h("div", { class: "continua-analysis__controls" },
                        h("span", { class: "continua-analysis__group" },
                            textButton("Play from the cursor", () => playFrom(cursor)),
                            textButton("Play from the mix-in", () => working.mixIn && playFrom(Math.max(0, working.mixIn.time - 2))),
                            textButton("Play from the mix-out", () => working.mixOut && playFrom(Math.max(0, working.mixOut.time - 2))),
                            playPauseButton),
                        h("span", { class: "continua-analysis__group" },
                            h("label", { class: "continua-analysis__toggle", title: "Click on the beats, with different clicks for downbeats and phrase starts" }, clicksBox, "Clicks"))),
                    h("div", { class: "continua-analysis__controls" },
                        h("span", { class: "continua-analysis__group" },
                            h("span", { class: "continua-analysis__shift" },
                                h("span", { class: "continua-analysis__shift-label" }, "Beats"),
                                iconButton("left", "Beats: all a millisecond earlier (with Shift, 10)", (event) => nudgeBeats(event.shiftKey ? -0.01 : -0.001), "continua-icon-button--small"),
                                iconButton("right", "Beats: all a millisecond later (with Shift, 10)", (event) => nudgeBeats(event.shiftKey ? 0.01 : 0.001), "continua-icon-button--small")),
                            shiftGroup("Downbeat", () => shiftDownbeats(-1), () => shiftDownbeats(1), "beat"),
                            shiftGroup("Downbeats from the cursor", () => shiftDownbeatsFromCursor(-1), () => shiftDownbeatsFromCursor(1), "beat"),
                            shiftGroup("Phrases", () => shiftPhrases(-1), () => shiftPhrases(1), "bar"),
                            shiftGroup("Phrases from the cursor", () => shiftPhrasesFromCursor(-1), () => shiftPhrasesFromCursor(1), "bar"),
                            shiftGroup("Mix-in", () => shiftPoint("mixIn", -1), () => shiftPoint("mixIn", 1), "bar"),
                            shiftGroup("Mix-out", () => shiftPoint("mixOut", -1), () => shiftPoint("mixOut", 1), "bar")),
                        h("span", { class: "continua-analysis__group" },
                            saveButton,
                            textButton("Analyse again", async () => {

                                try {

                                    const fresh = await Continua.Analyser.reanalyse(trackId);

                                    // Without the corrections it was showing.
                                    Continua.Player.previewAnalysis(trackId, null);

                                    working = JSON.parse(JSON.stringify({ ...fresh, overview: null }));
                                    working.overview = fresh.overview;
                                    analysis = fresh;
                                    isChanged = false;
                                    fromCursor = null;
                                    saveButton.disabled = true;
                                    draw();
                                }
                                catch (error) {

                                    showError(error);
                                }
                            }),
                            textButton("Add to the test cases", async () => {

                                if (isChanged) await save();

                                await Continua.TestCases.add(trackId, working);
                                Ren.PopupSuccessMessage("Added to the test cases");
                            }, null, "Keep this analysis, as checked by ear, to test the analysis against")))));

            const draw = () => {

                const { context, width, height } = prepareCanvas(canvas);
                const state = Continua.Player.getState();
                const playhead = state.current?.trackId === trackId ? state.current.position : null;

                canvasLines.show([drawWaveform(context, width, working, { from, to, playhead, cursor, lane: { top: 0, height }, labels: true })]);

                const beats = working.beats;

                summary.innerHTML = "";
                summary.append(...[
                    h("strong", {}, trackLabel(track)),
                    h("span", {}, working.bpm ? working.bpm.toFixed(4) + " BPM" : "No tempo found"),
                    h("span", {}, beats.length + " beats"),
                    h("span", {}, "mix-in " + (working.mixIn ? formatTime(working.mixIn.time) + " (" + working.mixIn.beats + " beats)" : "none")),
                    h("span", {}, "mix-out " + (working.mixOut ? formatTime(working.mixOut.time) + " (" + working.mixOut.beats + " beats)" : "none")),
                    working.corrected ? h("span", { class: "continua-analysis__corrected" }, "corrected by hand") : null,
                    working.failure ? h("span", { class: "continua-analysis__failure" }, working.failure) : null,
                    ...(working.warnings || []).map(warning => h("span", { class: "continua-analysis__warning" }, warning))
                ].filter(Boolean));
            };

            // Zooming about the pointer, and dragging to move the view.
            canvas.addEventListener("wheel", (event) => {

                event.preventDefault();

                const rect = canvas.getBoundingClientRect();
                const at = from + (event.clientX - rect.left) / rect.width * (to - from);
                const factor = event.deltaY > 0 ? 1.25 : 0.8;
                const span = Math.max(1, Math.min(working.duration, (to - from) * factor));

                from = Math.max(0, at - (at - from) * span / (to - from));
                to = Math.min(working.duration, from + span);
                from = Math.max(0, to - span);
                draw();
            }, { passive: false });

            // A click on a downbeat's line, or as good as, puts the cursor on it, so that it's clear whether
            // it's one of those from the cursor on.
            const toDownbeat = (time, tolerance) => {

                const isOnIt = (downbeat) => Math.abs(downbeat - time) <= Math.min(tolerance, 0.1);

                return Continua.Downbeats.getTimes(working).find(isOnIt) ?? time;
            };

            let drag = null;

            canvas.addEventListener("pointerdown", (event) => {

                // The right button is for the menu.
                if (event.button !== 0) return;

                drag = { x: event.clientX, from, to, moved: false };
                canvas.setPointerCapture(event.pointerId);
            });

            canvas.addEventListener("pointermove", (event) => {

                if (!drag) return;

                const rect = canvas.getBoundingClientRect();

                const shift = (drag.x - event.clientX) / rect.width * (drag.to - drag.from);

                if (Math.abs(drag.x - event.clientX) > 3) drag.moved = true;

                if (drag.moved) {

                    const span = drag.to - drag.from;

                    from = Math.max(0, Math.min(working.duration - span, drag.from + shift));
                    to = from + span;
                    draw();
                }
            });

            canvas.addEventListener("pointerup", (event) => {

                if (drag && !drag.moved) {

                    const rect = canvas.getBoundingClientRect();

                    cursor = toDownbeat(from + (event.clientX - rect.left) / rect.width * (to - from), 3 * (to - from) / rect.width);

                    // Even one that puts it where it was: what's before it now is left alone.
                    fromCursor = null;

                    if (isThisTrackPlaying()) Continua.Player.seek(cursor);

                    draw();
                }

                drag = null;
            });

            // Follows the playhead while this track plays.
            let isOpen = true;

            const follow = () => {

                if (!isOpen || !canvas.isConnected) return;

                const state = Continua.Player.getState();

                if (state.isPlaying && state.current?.trackId === trackId) {

                    const position = state.current.position;
                    const span = to - from;

                    if (position > to - span * 0.1 || position < from) {

                        from = Math.max(0, Math.min(working.duration - span, position - span * 0.1));
                        to = from + span;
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

        }, "Analysis: " + (track.title || "Untitled"), {
            width: 1100,
            height: 430,
            centred: true,
            popupReuseId: "continua-analysis",
            // Escape mustn't lose corrections that haven't been saved.
            disableCloseOnEscape: () => isChanged,
            // The player goes back to the saved analysis, its clicks as they were, and moving on.
            onClose: () => {

                Continua.Player.previewAnalysis(trackId, null);
                Continua.Player.holdQueue("analysis", false);

                if (wasClickingBeforeAnalysis !== null) Continua.Player.setIsClicking(wasClickingBeforeAnalysis);

                wasClickingBeforeAnalysis = null;
            }
        });
    };

    // -------------------------------------------------------------------------------------------
    // Test cases window
    // -------------------------------------------------------------------------------------------

    // Listening to a test case in the Test cases window: its track, with the clicks on the beats as corrected
    // by hand or as the analysis finds them afresh, switched between while it plays.  Kept outside the window's
    // contents, as it's also needed when the window closes.
    const listening = { testCase: null, found: null, which: "corrected", isAnalysing: false };

    // Removes the Test cases window's grid from Ren, which would otherwise keep it once the window has closed.
    let removeTestsGrid = null;

    const openTestCases = () => {

        Ren.PopupWindow("continua-tests-window", (container) => {

            removeTestsGrid?.();

            const summary = h("div", { class: "continua-tests__summary" });
            const gridElement = h("div", { class: "continua-tests__grid" });
            const none = h("p", { class: "continua-tests__none", hidden: true },
                "No test cases yet.  Open a track's analysis, check it by ear (correcting it if need be), and add it to the test cases.");
            const percent = (fraction) => fraction === undefined || fraction === null ? "" : Math.round(fraction * 100) + "%";

            const listenBar = h("div", { class: "continua-tests__listen" });

            // The test case's analysis as corrected by hand: the fresh one with the expected
            // results in place of its own.
            const correctedAnalysis = () => {

                const { expected } = listening.testCase;
                const found = listening.found;
                const point = (key) => expected[key] && { ...found[key], ...expected[key] };

                return { ...found, ...expected, mixIn: point("mixIn"), mixOut: point("mixOut") };
            };

            const shownToPlayer = () => listening.found && (listening.which === "found" ? listening.found : correctedAnalysis());

            const isListeningTrackPlaying = () => !!listening.testCase && Continua.Player.getState().current?.trackId === listening.testCase.trackId;

            const playListeningFrom = (time) => {

                const trackId = listening.testCase.trackId;

                // Clicks are needed to hear the beats.
                if (!Continua.Player.getState().isClicking) Continua.Player.setIsClicking(true);

                Continua.Player.previewAnalysis(trackId, shownToPlayer());

                if (isListeningTrackPlaying()) {

                    Continua.Player.seek(time);

                    // Asked to play, it does, even if it was paused.
                    if (!Continua.Player.getState().isPlaying) Continua.Player.togglePause();
                }
                else Continua.Player.playNow(trackId, time).then(() => Continua.Player.previewAnalysis(trackId, shownToPlayer())).catch(showError);
            };

            // From a little before the mix-in, or from the start if there's none.
            const playListeningFromMixIn = () => {

                const { mixIn } = listening.testCase.expected;

                playListeningFrom(mixIn ? Math.max(0, mixIn.time - 2) : 0);
            };

            // The tick box marking a test case as verified.
            const verifiedBox = (testCase, text) => h("label", {
                class: "continua-tests__choice",
                title: testCase.verifiedOn ?
                    "Verified on " + new Date(testCase.verifiedOn).toLocaleString() :
                    "Tick once you've listened to the whole track with its corrected beats, and they're right"
            },
                h("input", {
                    type: "checkbox",
                    "aria-label": "Verified",
                    checked: !!testCase.verifiedOn,
                    onChange: (event) => Continua.TestCases.setVerified(testCase.trackId, event.target.checked).catch(showError)
                }),
                text);

            const choose = (which) => {

                listening.which = which;

                if (listening.found) Continua.Player.previewAnalysis(listening.testCase.trackId, shownToPlayer());

                renderListenBar();
            };

            // The bar's play or pause button: it pauses the track listened to, or plays it on from where it was
            // paused, or, if it's not in the player (as when it's ended), from its mix-in.
            const playListeningButton = iconButton("play", "Play", () => {

                if (isListeningTrackPlaying()) Continua.Player.togglePause();
                else playListeningFromMixIn();
            }, "continua-icon-button--filled");

            const updatePlayListeningButton = () => showPlayOrPause(playListeningButton, isListeningTrackPlaying() && Continua.Player.getState().isPlaying);

            // The bar has the same controls whatever it's doing, disabled when they can't be used, and one
            // line of text above them, so that it's always as tall and nothing below it moves.
            const renderListenBar = () => {

                const { testCase, isAnalysing } = listening;
                const expected = testCase?.expected;
                const hint = "Listen to a test case (the play button on its row) to compare your corrected beats with those the analysis finds.";

                const radio = (which, text, title) => h("label", { class: "continua-tests__choice", title },
                    h("input", {
                        type: "radio",
                        name: "continua-tests-beats",
                        checked: listening.which === which,
                        onChange: () => choose(which)
                    }),
                    text);

                const pointButton = (text, point) => {

                    const button = textButton(text, () => playListeningFrom(Math.max(0, point.time - 2)));

                    button.disabled = !point;

                    return button;
                };

                const playing = h("fieldset", { class: "continua-analysis__group continua-tests__controls" },
                    textButton("Play from the start", () => playListeningFrom(0)),
                    pointButton("From the mix-in", expected?.mixIn),
                    pointButton("From the mix-out", expected?.mixOut),
                    playListeningButton);

                const comparing = h("fieldset", { class: "continua-analysis__group continua-tests__controls" },
                    "Beats:",
                    radio("corrected", "Corrected", "The beats as you corrected them, saved in the test case"),
                    radio("found", "Found by the analysis", "The beats the analysis finds in the track now, before any correction"),
                    textButton("Switch", () => choose(listening.which === "found" ? "corrected" : "found"), null, "Switch between the two while it plays"),
                    verifiedBox(testCase || {}, "Verified"));

                playing.disabled = !testCase || isAnalysing;
                comparing.disabled = !testCase;

                updatePlayListeningButton();

                listenBar.innerHTML = "";
                listenBar.append(
                    testCase
                        ? h("strong", { class: "continua-tests__listen-title" }, trackLabel(testCase) + (isAnalysing ? " (analysing…)" : ""))
                        : h("span", { class: "continua-tests__listen-title continua-tests__listen-hint", title: hint }, hint),
                    playing,
                    comparing);
            };

            const listen = async (testCase) => {

                if (listening.testCase && listening.testCase.trackId !== testCase.trackId) Continua.Player.previewAnalysis(listening.testCase.trackId, null);

                listening.testCase = testCase;

                // Nothing follows it automatically meanwhile: the player stops at its end.
                Continua.Player.holdQueue("tests", true);

                // Only the mix points of a fresh analysis are kept once the page has been reloaded.
                const { found } = Continua.TestCases.getResult(testCase) || {};

                listening.found = found?.beats ? found : null;
                listening.isAnalysing = false;

                // The fresh analysis comes from running the test, if it isn't here.
                if (!listening.found) {

                    listening.isAnalysing = true;
                    renderListenBar();

                    await Continua.TestCases.run([testCase.trackId]);

                    if (listening.testCase?.trackId !== testCase.trackId) return;

                    listening.isAnalysing = false;

                    // The test case may have been corrected meanwhile (see refreshListening).
                    const entry = Continua.TestCases.getResult(listening.testCase);

                    if (!entry?.found?.beats) {

                        renderListenBar();
                        showError(new Error(entry?.error || "The track couldn't be analysed"));
                        return;
                    }

                    listening.found = entry.found;
                }

                renderListenBar();
                playListeningFromMixIn();
            };

            // The columns of the grid of test cases.  Each has its value, which the grid sorts, filters and
            // exports by, and show, which draws its cell (see Ren.Extensions.registerCellRenderer) from the test
            // case and how its test stands, so that it can be redrawn while the tests run without redrawing the grid.
            const percentageColumn = (name, heading, tooltip) => ({
                name,
                heading,
                tooltip,
                format: "percentage",
                minWidth: 80,
                getValue: ({ result }) => result?.[name] ?? null,
                show: ({ result }) => percent(result?.[name])
            });

            // A mix point's result: with its time if it's not the expected one, valid or not.
            const mixPointColumn = (name, heading) => {

                const getText = ({ entry, result }) => {

                    if (!result) return "";

                    return (result[name] ? "✓" : "✗") + (result[name] === "same" ? "" : " " + describeMixPoint(entry.found?.[name]));
                };

                return {
                    name,
                    heading,
                    type: "string",
                    minWidth: 80,
                    getValue: getText,
                    show: (test) => {

                        if (!test.result) return "";

                        const verdict = {
                            same: "As expected",
                            valid: "Not the one expected, but a valid place to mix: on one of the test case's phrase starts, in the right part of the track"
                        }[test.result[name]] || "Not the one expected, nor another valid place to mix";

                        return h("span", {
                            title: verdict + ".  Expected: " + describeMixPoint(test.testCase.expected[name]) + ", found: " + describeMixPoint(test.entry.found?.[name])
                        }, getText(test));
                    }
                };
            };

            const describeMixPoint = (point) => point ? formatTime(point.time) : "none";

            const showButtons = ({ testCase, isPending }) => {

                const testButton = iconButton("tests", "Test this track", () => Continua.TestCases.run([testCase.trackId]).catch(showError), "continua-icon-button--small");

                testButton.disabled = isPending;

                return h("span", { class: "continua-tests__buttons" },
                    testButton,
                    iconButton("play", "Listen: the track with its corrected beats, or those the analysis finds", () => listen(testCase).catch(showError), "continua-icon-button--small"),
                    iconButton("analysis", "Analysis", () => Continua.Requests.continuaAnalysisWindow.notify(testCase.trackId), "continua-icon-button--small"),
                    iconButton("remove", "Remove this test case", () => {

                        Ren.PopupConfirm("Remove the test case for " + trackLabel(testCase) + "?", "Remove test case", () => Continua.TestCases.remove(testCase.trackId));
                    }, "continua-icon-button--small"));
            };

            const getOutcome = ({ entry, result }) => !entry ? "" : entry.isRunning ? "Running…" : entry.isWaiting ? "Waiting…" : entry.error || (result.passed ? "Passed" : "Failed");

            const COLUMNS = [
                { name: "trackId", heading: "Track ID", type: "string", isHidden: true, getValue: ({ testCase }) => testCase.trackId },
                // Shown by a renderer as its text, as Ren would show any HTML in a title as HTML.
                {
                    name: "track",
                    heading: "Track",
                    type: "string",
                    getValue: ({ testCase }) => trackLabel(testCase),
                    show: ({ testCase }) => trackLabel(testCase)
                },
                {
                    name: "verified",
                    heading: "Verified",
                    type: "string",
                    minWidth: 75,
                    getValue: ({ testCase }) => testCase.verifiedOn ? "Yes" : "No",
                    show: ({ testCase }) => verifiedBox(testCase)
                },
                {
                    name: "expectedBpm",
                    heading: "BPM",
                    tooltip: "The BPM expected",
                    type: "number",
                    minWidth: 75,
                    getValue: ({ testCase }) => testCase.expected.bpm || null,
                    show: ({ testCase }) => formatBpm(testCase.expected.bpm, 3)
                },
                {
                    name: "bpmError",
                    heading: "BPM error",
                    tooltip: "How far the BPM found is from the one expected",
                    type: "number",
                    minWidth: 85,
                    getValue: ({ result }) => result?.bpmError ?? null,
                    show: ({ result }) => {

                        const error = result?.bpmError ?? null;

                        return error === null ? "" : (error >= 0 ? "+" : "") + error.toFixed(4);
                    }
                },
                percentageColumn("beatsFound", "Beats", "How many of the expected beats were found"),
                percentageColumn("extraBeats", "Extra", "Beats found that weren't expected"),
                percentageColumn("downbeats", "Downbeats", "How many of the expected downbeats were found"),
                percentageColumn("phrases", "Phrases", "How many of the expected phrase starts were found"),
                mixPointColumn("mixIn", "Mix-in"),
                mixPointColumn("mixOut", "Mix-out"),
                {
                    name: "outcome",
                    heading: "Result",
                    type: "string",
                    minWidth: 90,
                    getValue: getOutcome,
                    show: (test) => h("span", {
                        class: test.result ? (test.result.passed ? "continua-tests__passed" : "continua-tests__failed") : null,
                        title: test.entry?.error
                    }, getOutcome(test))
                },
                { name: "actions", heading: "Actions", type: "string", minWidth: 125, getValue: () => "", show: showButtons }
            ];

            const DATA_SOURCE = "ContinuaTestCases";
            const ROW_HEIGHT = 30;

            // The test cases shown, by track id, and what the grid's data was last made from.
            const shown = new Map();
            let shownData = null;
            let grid = null;

            const getTest = (testCase) => {

                const entry = Continua.TestCases.getResult(testCase);

                return { testCase, entry, result: entry?.result, isPending: !!(entry?.isRunning || entry?.isWaiting) };
            };

            const fillCell = (cell) => {

                const testCase = shown.get(cell.dataset.trackId);
                const column = COLUMNS.find(({ name }) => name === cell.dataset.column);

                if (testCase) cell.replaceChildren(column.show(getTest(testCase)));
            };

            for (const { name, show } of COLUMNS) {

                if (!show) continue;

                Ren.Extensions.registerCellRenderer("continuaTests-" + name, ({ rowVals, isGroupRow }) => {

                    if (isGroupRow) return null;

                    const cell = h("span", { class: "continua-tests__cell", "data-column": name, "data-track-id": rowVals["Track ID"] });

                    fillCell(cell);

                    return cell;
                });
            }

            const setData = (tests) => {

                const collection = Ren.DataSourcesAdapter_ArrayOfObjects.adaptResponse({
                    columns: COLUMNS.map(({ name, heading, type, format }) => ({ name, heading, type, format })),
                    rows: tests.map(test => Object.fromEntries(COLUMNS.map(({ name, getValue }) => [name, getValue(test)])))
                }, DATA_SOURCE, "Test cases");

                for (const columnModel of collection.TabularDataSets[0].TabularDatas[0].ColumnModels) {

                    if (COLUMNS.find(({ name }) => name === columnModel.ColumnId)?.isHidden) columnModel.Visible = false;
                }

                Ren.DataSources_ProduceDataSource.produceDataSourceFromTabularDataSetCollection(collection, DATA_SOURCE);
            };

            // Once, so that columns widened by hand stay as they are: wide enough for what the cells show, with
            // the track's name taking the rest of the window.
            const setColumnWidths = () => {

                const gridState = grid.instance.gridState[0];
                const { ColumnModels } = grid.instance.dataGrids[0].tabularData;
                const widths = new Map();
                let trackIndex = null;
                let total = 0;

                ColumnModels.forEach(({ ColumnId, Visible }, index) => {

                    if (!Visible) return;

                    if (ColumnId === "track") {

                        trackIndex = index;
                        return;
                    }

                    const width = Math.max(gridState.columnWidths[index], COLUMNS.find(({ name }) => name === ColumnId).minWidth);

                    widths.set(index, width);
                    total += width;
                });

                widths.set(trackIndex, Math.max(160, gridElement.clientWidth - total - gridState.rowHeadingWidth - 24));
                gridState.setColumnWidths(widths);
            };

            const createGrid = () => {

                grid = Ren.VisualisationCreator.createVisualisation({
                    visualisationTypeName: "GridSet",
                    dataSourceUri: DATA_SOURCE,
                    targetElement: gridElement,
                    dataGroupingSettingsGroup: DATA_SOURCE,
                    gridStateGroup: DATA_SOURCE,
                    excludeFromSerialization: true,
                    settingsNonSerializable: true,
                    columnDefaults: {},
                    rowHeight: ROW_HEIGHT,
                    maxHeight: "100%",
                    maxWidth: "100%",
                    statBar: false,
                    totalsRow: "None",
                    variations: false,
                    quickLinks: false,
                    undoLinks: false
                });

                Ren.DataGroupingSettingsCollection.waitForDataGroupingSettings(DATA_SOURCE, grid.visualisationGuid, (settings) => {

                    for (const { name, tooltip, show } of COLUMNS) {

                        const column = settings.dataRows.columns[name] ??= {};

                        if (show) column.cellRenderer = "continuaTests-" + name;
                        if (tooltip) column.headingTooltip = tooltip;
                    }
                });

                Ren.Messages.Events.visualisationRendered.handle(() => {

                    if (!grid?.isRendered) return;

                    setColumnWidths();

                    return false;
                });
            };

            // Draws the grid again from its new data, scrolled to where it was.  Ren keeps its sorting, filters and columns.
            const recreateGrid = () => {

                const getViewport = () => gridElement.querySelector(".ren-grid-set__viewport");
                const { scrollLeft, scrollTop } = getViewport();

                Ren.Messages.Events.visualisationRendered.handle(() => {

                    if (!grid?.isRendered) return;

                    // Ren sizes the rows in the next frame.
                    requestAnimationFrame(() => requestAnimationFrame(() => getViewport()?.scrollTo(scrollLeft, scrollTop)));

                    return false;
                });

                grid.recreate();
            };

            const destroyGrid = () => {

                if (grid) Ren.VisualisationCollection.destroyVisualisation(grid);

                grid = null;
                shownData = null;
            };

            // The grid fits its rows to its own height, so it's told when the window changes it.
            const resizeObserver = new ResizeObserver(() => Ren.Messages.Requests.repaint.notify());

            resizeObserver.observe(gridElement);

            removeTestsGrid = () => {

                resizeObserver.disconnect();
                destroyGrid();
                removeTestsGrid = null;
            };

            const render = async () => {

                const testCases = await Continua.TestCases.getAll();

                if (!gridElement.isConnected) return;

                shown.clear();
                testCases.forEach(testCase => shown.set(testCase.trackId, testCase));

                const tests = testCases.map(getTest);

                // While tests are running, only the cells are redrawn, so that the rows stay where they are.  The
                // grid's data, which it sorts and filters by, follows once they've finished.
                const isRunning = tests.some(({ isPending }) => isPending);
                const caseData = JSON.stringify(testCases.map(({ trackId, savedOn, verifiedOn }) => [trackId, savedOn, verifiedOn]));
                const data = { caseData, all: caseData + JSON.stringify(tests.map(test => COLUMNS.map(({ getValue }) => getValue(test)))) };

                none.hidden = testCases.length > 0;

                if (!testCases.length) destroyGrid();
                else if (!grid) {

                    setData(tests);
                    createGrid();
                    shownData = data;
                }
                else if (data.caseData !== shownData.caseData || (!isRunning && data.all !== shownData.all)) {

                    setData(tests);
                    recreateGrid();
                    shownData = data;
                }
                else gridElement.querySelectorAll(".continua-tests__cell").forEach(fillCell);

                const done = tests.filter(({ result }) => result);
                const passed = done.filter(({ result }) => result.passed).length;
                const verified = testCases.filter(testCase => testCase.verifiedOn).length;

                summary.textContent = (done.length ? passed + " of " + done.length + " passed" : testCases.length + " test cases") +
                    (testCases.length ? ", " + verified + " of " + testCases.length + " verified" : "");
            };

            const runAll = () => Continua.TestCases.run().catch(showError);

            const exportFile = async () => {

                const blob = new Blob([await Continua.TestCases.exportJson()], { type: "application/json" });
                const link = h("a", { href: URL.createObjectURL(blob), download: "continua-test-cases.json" });

                document.body.append(link);
                link.click();
                link.remove();
                setTimeout(() => URL.revokeObjectURL(link.href), 10000);
            };

            const importFile = () => {

                const input = h("input", { type: "file", accept: ".json,application/json" });

                input.addEventListener("change", async () => {

                    try {

                        const outcome = await Continua.TestCases.importJson(await input.files[0].text());

                        Ren.PopupSuccessMessage(outcome.imported + " imported" + (outcome.unmatched ? ", " + outcome.unmatched + " not in this library" : ""));
                    }
                    catch (error) {

                        showError(error);
                    }
                });

                input.click();
            };

            container.append(h("div", { class: "continua-tests" },
                h("div", { class: "continua-tests__top" },
                    textButton("Run all the tests", runAll, "continua-button--primary"),
                    textButton("Export…", exportFile),
                    textButton("Import…", importFile),
                    summary),
                listenBar,
                h("p", { class: "continua-tests__help" },
                    "Each test analyses the track afresh and compares it with the analysis checked by ear.  A beat counts as found within " +
                    Math.round(Continua.TestCases.BEAT_TOLERANCE * 1000) + " ms.  A test passes with the BPM within " + Continua.TestCases.BPM_TOLERANCE + ", 95% of the beats and downbeats, 90% of the phrase starts, and both mix points: those expected, or others that are valid too, which are shown with their times."),
                none,
                gridElement));

            // The test case being listened to may have been verified, or corrected again meanwhile, in
            // which case the clicks follow the new corrections.
            const refreshListening = async () => {

                if (!listening.testCase) return;

                const fresh = (await Continua.TestCases.getAll()).find(testCase => testCase.trackId === listening.testCase.trackId);

                if (!fresh) return;

                const isCorrected = fresh.savedOn !== listening.testCase.savedOn;

                listening.testCase = fresh;

                if (isCorrected && listening.found && isListeningTrackPlaying()) Continua.Player.previewAnalysis(fresh.trackId, shownToPlayer());

                renderListenBar();
            };

            Continua.Events.continuaTestCasesChanged.handle(() => {

                render();
                refreshListening().catch(showError);
            });

            Continua.Events.continuaTestResultsChanged.handle(() => {

                render();

                // The one being listened to, if it's been run again: its fresh beats are these now.
                const { testCase } = listening;
                const found = testCase && !listening.isAnalysing ? Continua.TestCases.getResult(testCase)?.found : null;

                if (!found?.beats || found === listening.found) return;

                listening.found = found;

                if (isListeningTrackPlaying()) Continua.Player.previewAnalysis(testCase.trackId, shownToPlayer());
            });

            Continua.Events.continuaPlayerChanged.handle(updatePlayListeningButton);

            render();
            renderListenBar();

        }, "Test cases", {
            // Most of the screen's height, for the table.
            width: Math.min(1400, window.innerWidth - 40),
            height: Math.max(460, window.innerHeight - 80),
            centred: true,
            // The grid scrolls its own rows.
            verticalScrollbar: false,
            horizontalScrollbar: false,
            popupReuseId: "continua-tests",
            // The player goes back to the saved analysis of the track listened to, and moving on.
            onClose: () => {

                removeTestsGrid?.();

                if (listening.testCase) {

                    Continua.Player.previewAnalysis(listening.testCase.trackId, null);
                    Continua.Player.holdQueue("tests", false);
                }

                listening.testCase = null;
                listening.found = null;
                listening.isAnalysing = false;
            }
        });
    };

    Continua.Requests.continuaAnalysisWindow.handle((trackId) => openAnalysis(trackId).catch(showError));
    Continua.Requests.continuaTestCasesWindow.handle(() => openTestCases());

    // -------------------------------------------------------------------------------------------
    // The visualisation types
    // -------------------------------------------------------------------------------------------

    const register = (visualisationTypeName, tagName, create) => Ren.Extensions.registerVisualisationType(
        {
            visualisationTypeName,
            tagName,
            renderImmediately: true,
            availableOptions: {},
            synchronisedOptions: {},
            defaultOptions: {
                suppressLoadingAnimation: true
            },
            getCreateFunction: () => create
        },
        { selfClosing: true });

    register("ContinuaNowPlaying", "ren-continua-now-playing", createNowPlaying);
    register("ContinuaLibrary", "ren-continua-library", createLibrary);
    register("ContinuaQueue", "ren-continua-queue", createQueue);
})();
