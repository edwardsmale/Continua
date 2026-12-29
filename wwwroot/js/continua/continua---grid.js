/**
 * What the page's Ren data grids share: how they look, and waiting for them to be drawn.
 */
Continua.Grid = (() => {

    "use strict";

    const ROW_HEIGHT = 32;

    // The colours of every other row and the row last clicked.  Ren needs the colours themselves, not CSS
    // variables, so they're read again when dark mode changes.
    const getRowColours = (isClickedRowShown) => {

        const styles = getComputedStyle(document.body);
        const getColour = (name) => styles.getPropertyValue("--continua-" + name).trim();

        return {
            alternateRowBackgrounds: { first: null, second: getColour("odd") },
            clickedRowBackground: isClickedRowShown ? getColour("selected") : null
        };
    };

    /**
     * Gets the options of a grid that fills its element (which has the continua-grid class): plain headings
     * that sort when clicked, no gridlines, and no cell picked out when it's clicked.  The row last clicked can be.
     */
    const getOptions = (isClickedRowShown) => ({
        visualisationTypeName: "GridSet",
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
        undoLinks: false,
        simpleColumnHeadings: true,
        showVerticalGridlines: false,
        showHorizontalGridlines: false,
        headingFontStyle: "font-size: 0.8rem",
        selectClickedCell: false,
        ...getRowColours(isClickedRowShown)
    });

    /**
     * Keeps a grid's colours to dark mode, given a function that gets its visualisation, or null.
     */
    const followDarkMode = (getVisualisation, isClickedRowShown) => {

        Continua.Events.continuaDarkModeChanged.handle(() => {

            const visualisation = getVisualisation();

            if (visualisation) Ren.DataGridRowColours.setSettings(visualisation, getRowColours(isClickedRowShown));
        });
    };

    /**
     * Calls a function once, when the grid has next been drawn.
     */
    const whenRendered = (getVisualisation, action) => {

        Ren.Messages.Events.visualisationRendered.handle(() => {

            if (!getVisualisation()?.isRendered) return;

            action();

            return false;
        });
    };

    return {
        ROW_HEIGHT,
        getOptions,
        followDarkMode,
        whenRendered
    };
})();
