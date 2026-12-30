/**
 * Starts Continua, once the page's visualisations exist.
 */
Continua.StartUp = (() => {

    "use strict";

    let hasStarted = false;

    /**
     * Loads everything stored, then reads the music folders for changes, and starts the background
     * analysis.
     */
    const start = async () => {

        if (hasStarted) return;

        hasStarted = true;

        try {

            await Continua.AnalysisQueue.load();
            await Continua.Playlists.load();
            await Continua.TestRunner.load();
            await Continua.Player.load();
            await Continua.Library.load();
        }
        catch (error) {

            console.error(error);
            Ren.PopupErrorMessage(
                "Continua couldn't load its library.\n\n" + Ren.HtmlUtils.escapeHtml(error.message),
                { title: "Continua" });
        }
    };

    return { start };
})();
