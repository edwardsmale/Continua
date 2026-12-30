/**
 * Registers the parts of the page as types of Ren visualisation, which Views/Home/Index.cshtml puts
 * in their places.
 */
Continua.Visualisations = (() => {

    "use strict";

    /**
     * @param {function} create - Creates the visualisation, returning { element }.
     */
    const register = (visualisationTypeName, tagName, create) =>
        Ren.Extensions.registerVisualisationType(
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

    return { register };
})();
