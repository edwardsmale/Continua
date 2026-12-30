/**
 * The library's buttons to export it to a file and import it, and its status line, which says how
 * they're going.
 */
Continua.LibraryPanelTransfer = () => {

    "use strict";

    const { h, showError, textButton } = Continua.Elements;

    const status = h("div", { class: "continua-status", "aria-live": "polite" });

    const IMPORTED_KEY = "continua-imported";

    const showProgress = (text) => (fraction) => {
        status.textContent = text + " " + Math.round(fraction * 100) + "%";
    };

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

        const input = h(
            "input",
            {
                type: "file",
                accept: ".gz,.json,application/gzip,application/json"
            });

        input.addEventListener("change", async () => {

            importButton.disabled = true;

            try {

                const outcome = await Continua.LibraryImport.importFile(
                    input.files[0],
                    showProgress("Importing the library:"));

                // Said once the page has loaded again, with what was imported.
                sessionStorage.setItem(
                    IMPORTED_KEY,
                    "Imported.  New tracks: " + outcome.tracks + ", playlists: " +
                    outcome.playlists + ", test cases: " + outcome.testCases + "." +
                    (outcome.duplicates
                        ? "  Duplicate tracks left out: " + outcome.duplicates + "."
                        : ""));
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

    const exportButton = textButton(
        "Export…",
        () => exportLibrary().catch(showError),
        "",
        "Save the library, playlists, analyses and test cases (not the music) to a file, to " +
        "import elsewhere");
    const importButton = textButton(
        "Import…",
        importLibrary,
        "",
        "Add a library exported from another browser, computer or site to this one");

    return { status, exportButton, importButton };
};
