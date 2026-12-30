/**
 * The mixer: a DJ mixer's controls, which move as the player mixes, and can be moved by hand (or
 * double-clicked, to put them back).
 *
 * It's a popup visualisation, popped in to the player's bar, where there's a space for it (see
 * Continua.NowPlaying). Popped out, by the arrow in its corner, it's a window that can be moved and
 * made larger, until the one in its title bar, or the player's mixer button, puts it back in its
 * space.  The player's button otherwise hides or shows it.
 */
Continua.Mixer = () => {

    "use strict";

    const { h } = Continua.Elements;

    // Kept in localStorage, as the waveforms' height is, so that the page doesn't move as it loads.
    const HIDDEN_KEY = "continua-mixer-hidden";

    // The window's size, in pixels, as it's popped out.
    const WINDOW_WIDTH = 453;
    const WINDOW_HEIGHT = 202;

    // How far below the player it is then, with its title bar in between.
    const WINDOW_GAP = 40;

    const slot = document.querySelector(".js-continua-mixer-slot");
    const panel = Continua.MixerPanel((control, side, value) =>
        Continua.Requests.continuaMoveMixerControl.notify(control, side, value));

    let isHidden = localStorage.getItem(HIDDEN_KEY) === "true";
    let popup = null;
    let wasPoppedIn = true;

    // Puts it over its space in the player, if it's popped in.
    const arrange = () => {

        if (!popup) return;

        const isPoppedIn = popup.isPoppedIn;

        slot.classList.toggle("continua-now-playing__mixer--hidden", isHidden || !isPoppedIn);

        // Ren's hiding of the window leaves its arrow in sight.
        panel.element.closest(".ren-report-popup-window").classList.toggle(
            "continua-mixer-window--hidden",
            isPoppedIn && !slot.offsetWidth);

        if (isPoppedIn) {

            const rect = slot.getBoundingClientRect();

            // The space isn't there where the page is too narrow for it.
            if (!rect.width) {
                popup.hide();
            }
            else {

                popup.setLeftPos(rect.left + window.scrollX);
                popup.setTopPos(rect.top + window.scrollY);
                popup.setWidth(rect.width);
                popup.setHeight(rect.height);
                popup.show();
            }
        }
        else if (wasPoppedIn) {

            popup.setWidth(WINDOW_WIDTH);
            popup.setHeight(WINDOW_HEIGHT);

            // Below the player, so that it doesn't cover the button that puts it back.
            const player = slot.closest(".continua-now-playing").getBoundingClientRect();

            popup.setTopPos(player.bottom + window.scrollY + WINDOW_GAP);
        }

        wasPoppedIn = isPoppedIn;
    };

    // Puts it back in its space, wherever its window has been moved to.
    const popIn = () => {

        popup.popIn();
        arrange();
    };

    const toggle = () => {

        if (popup && !popup.isPoppedIn) {

            popIn();
            return;
        }

        isHidden = !isHidden;
        localStorage.setItem(HIDDEN_KEY, isHidden);
        arrange();
    };

    // Ren's own button for this is only shown while a report's being edited.  This has the same
    // arrow as that one.
    const addPopInButton = (popupWindow) => {

        const button = h(
            "button",
            {
                type: "button",
                class: "continua-mixer-pop-in",
                title: "Put the mixer back in the player",
                "aria-label": "Put the mixer back in the player"
            },
            "⮟");

        // Kept from the title bar, which would start to move the window.
        for (const type of ["pointerdown", "mousedown"]) {
            button.addEventListener(type, (event) => event.stopPropagation());
        }

        button.addEventListener("click", popIn);
        popupWindow.querySelector(".ren-report-popup-window__title-bar").append(button);
    };

    // Its popup window is made around it after it's created.
    const findPopup = () => {

        popup = Ren.VisualisationCollection.getVisualisations().find(visualisation =>
            visualisation.visualisationTypeName === "ContinuaMixer")?.popup ?? null;

        const popupWindow = panel.element.closest(".ren-report-popup-window");

        if (!popup || !popupWindow) {

            requestAnimationFrame(findPopup);
            return;
        }

        addPopInButton(popupWindow);

        // Its class says whether it's popped in.
        new MutationObserver(() => {
            if (popup.isPoppedIn !== wasPoppedIn) arrange();
        }).observe(popupWindow, { attributeFilter: ["class"] });

        const observer = new ResizeObserver(arrange);

        observer.observe(slot);
        observer.observe(slot.parentElement);
        observer.observe(document.body);
        arrange();
    };

    slot.classList.toggle("continua-now-playing__mixer--hidden", isHidden);
    requestAnimationFrame(findPopup);

    Continua.Requests.continuaToggleMixer.handle(toggle);
    Continua.Events.continuaMixerChanged.handle(panel.show);
    panel.show(Continua.PlayerMixer.getControls());

    return { element: panel.element };
};

Continua.Visualisations.register("ContinuaMixer", "ren-continua-mixer", Continua.Mixer);
