/**
 * The Test cases window's buttons to export them to a file and import them.
 */
Continua.TestCasesWindowFiles = () => {

    "use strict";

    const { h, showError } = Continua.Elements;

    const exportFile = async () => {

        const blob = new Blob(
            [await Continua.TestCasesFiles.exportJson()],
            { type: "application/json" });
        const link = h(
            "a",
            {
                href: URL.createObjectURL(blob),
                download: "continua-test-cases.json"
            });

        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    };

    const importFile = () => {

        const input = h("input", { type: "file", accept: ".json,application/json" });

        input.addEventListener("change", async () => {

            try {

                const outcome = await Continua.TestCasesFiles.importJson(await input.files[0]
                    .text());

                Ren.PopupSuccessMessage(outcome.imported + " imported" +
                    (outcome.unmatched ? ", " + outcome.unmatched + " not in this library" : ""));
            }
            catch (error) {

                showError(error);
            }
        });

        input.click();
    };

    return { exportFile, importFile };
};
