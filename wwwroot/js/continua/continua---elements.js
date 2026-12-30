/**
 * Creating the page's elements: any element, icons and buttons.
 */
Continua.Elements = (() => {

    "use strict";

    /**
     * Creates an element, with attributes (on* ones as listeners, class as the class name) and
     * children (strings as text).
     */
    const h = (tag, attributes, ...children) => {

        const element = document.createElement(tag);

        for (const [name, value] of Object.entries(attributes || {})) {

            if (value === null || value === undefined || value === false) continue;

            if (name.startsWith("on")) {
                element.addEventListener(name.substring(2).toLowerCase(), value);
            }
            else if (name === "class") {
                element.className = value;
            }
            else if (name === "html") {
                element.innerHTML = value;
            }
            else {
                element.setAttribute(name, value === true ? "" : value);
            }
        }

        for (const child of children.flat()) {

            if (child === null || child === undefined || child === false) continue;

            element.appendChild(typeof child === "string" || typeof child === "number"
                ? document.createTextNode(String(child))
                : child);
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
        mixer: "M5 4v16M12 4v16M19 4v16M2.5 9h5M9.5 15h5M16.5 7h5",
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

        const style = filled
            ? 'fill="currentColor"'
            : 'fill="none" stroke="currentColor" stroke-width="2" ' +
                'stroke-linecap="round" stroke-linejoin="round"';

        return '<svg class="continua-icon" viewBox="0 0 24 24" aria-hidden="true">' +
            `<path d="${ICONS[name]}" ${style}/></svg>`;
    };

    /**
     * An icon button, with its tooltip (and its label for screen readers).
     */
    const iconButton = (name, title, onClick, extraClass) => h(
        "button",
        {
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
     * Makes an icon button a pause button while playing, or else a play button.  Only when it
     * changes, as this may be called several times a second: replacing the icon between the mouse
     * going down on it and coming up would lose the click.
     */
    const showPlayOrPause = (button, isPlaying) => {

        const title = isPlaying ? "Pause" : "Play";

        if (button.title === title) return;

        button.innerHTML = icon(isPlaying ? "pause" : "play");
        button.title = title;
        button.setAttribute("aria-label", title);
    };

    const textButton = (text, onClick, extraClass, title) => h(
        "button",
        {
            type: "button",
            class: "continua-button" + (extraClass ? " " + extraClass : ""),
            title,
            onClick
        },
        text);

    const showError = (error) => Ren.PopupErrorMessage(
        Ren.HtmlUtils.escapeHtml(error?.message || String(error)),
        { title: "Continua" });

    return {
        h,
        icon,
        iconButton,
        showPlayOrPause,
        textButton,
        showError
    };
})();
