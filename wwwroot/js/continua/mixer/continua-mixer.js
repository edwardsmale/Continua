/**
 * The mixer: a DJ mixer's controls, which move as the player mixes, and can be moved by hand (or
 * double-clicked, to put them back).
 *
 * It's a popup visualisation, popped in to the player's bar, where there's a space for it (see
 * Continua.NowPlaying).  Popped out, by its menu's "Convert to popup", it's a window that can be
 * made larger, until the player's mixer button puts it back.  That button otherwise hides or shows
 * it.
 */
Continua.Mixer = () => {

    "use strict";

    // Kept in localStorage, as the waveforms' height is, so that the page doesn't move as it loads.
    const HIDDEN_KEY = "continua-mixer-hidden";

    // The window's size, in pixels, as it's popped out.
    const WINDOW_WIDTH = 480;
    const WINDOW_HEIGHT = 262;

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

    const toggle = () => {

        if (popup && !popup.isPoppedIn) {
            popup.popIn();
        }
        else {

            isHidden = !isHidden;
            localStorage.setItem(HIDDEN_KEY, isHidden);
        }

        arrange();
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
