/**
 * The player's switch for dark mode.
 */
Continua.NowPlayingDarkMode = () => {

    "use strict";

    const { h } = Continua.Elements;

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

    darkModeSwitch.onClick(() => setDarkMode(!Continua.WaveformPalette.isDarkMode(), true));

    darkModeSwitch.element.setAttribute("role", "switch");
    darkModeSwitch.element.setAttribute("tabindex", "0");
    darkModeSwitch.element.setAttribute("aria-labelledby", "continua-dark-mode-label");
    darkModeSwitch.element.addEventListener("keydown", (event) => {

        if (event.key !== " " && event.key !== "Enter") return;

        event.preventDefault();
        setDarkMode(!Continua.WaveformPalette.isDarkMode(), true);
    });

    const darkModeControl = h(
        "span",
        {
            class: "continua-dark-mode",
            title: "Dark mode"
        },
        h("span", { id: "continua-dark-mode-label", class: "continua-dark-mode__label" }, "Dark"),
        darkModeSwitch.element);

    Continua.Store.getSetting("darkMode", null).then(dark =>
        setDarkMode(
            dark === null ? window.matchMedia("(prefers-color-scheme: dark)").matches : dark,
            false));

    return { darkModeControl };
};
