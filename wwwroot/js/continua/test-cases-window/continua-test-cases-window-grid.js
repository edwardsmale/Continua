/**
 * The grid of test cases, a Ren data grid.
 */
Continua.TestCasesWindowGrid = (view) => {

    "use strict";

    const { h } = Continua.Elements;

    const gridElement = h("div", { class: "continua-grid continua-tests__grid" });

    const DATA_SOURCE = "ContinuaTestCases";

    const fillCell = (cell) => {

        const testCase = view.shown.get(cell.dataset.trackId);
        const column = view.columns.COLUMNS.find(({ name }) => name === cell.dataset.column);

        if (testCase) cell.replaceChildren(column.show(view.rendering.getTest(testCase)));
    };

    for (const { name, show } of view.columns.COLUMNS) {

        if (!show) continue;

        Ren.Extensions.registerCellRenderer("continuaTests-" + name, ({ rowVals, isGroupRow }) => {

            if (isGroupRow) return null;

            const cell = h(
                "span",
                {
                    class: "continua-tests__cell",
                    "data-column": name,
                    "data-track-id": rowVals["Track ID"]
                });

            fillCell(cell);

            return cell;
        });
    }

    const fillCells = () => gridElement.querySelectorAll(".continua-tests__cell").forEach(fillCell);

    const setData = (tests) =>
        Continua.Grid.setData(DATA_SOURCE, "Test cases", "trackId", view.columns.COLUMNS, tests);

    const updateData = (tests) =>
        Continua.Grid.updateData(DATA_SOURCE, view.columns.COLUMNS, tests);

    // Once, so that columns widened by hand stay as they are: wide enough for what the cells show,
    // with the track's name taking the rest of the window.
    const setColumnWidths = () => {

        const gridState = view.visualisation.instance.gridState[0];
        const { ColumnModels } = view.visualisation.instance.dataGrids[0].tabularData;
        const widths = new Map();
        let trackIndex = null;
        let total = 0;

        ColumnModels.forEach(({ ColumnId, Visible }, index) => {

            if (!Visible) return;

            if (ColumnId === "track") {

                trackIndex = index;
                return;
            }

            const width = Math.max(
                gridState.columnWidths[index],
                view.columns.COLUMNS.find(({ name }) => name === ColumnId).minWidth);

            widths.set(index, width);
            total += width;
        });

        widths.set(
            trackIndex,
            Math.max(160, gridElement.clientWidth - total - gridState.rowHeadingWidth - 24));
        gridState.setColumnWidths(widths);
    };

    // The track's name is on the left, and everything else centred.
    const getAlignment = (columnName) => columnName === "track" ? "left" : "centre";

    // The headings', which Ren keeps with the columns' widths.  The cells' are in the data grouping
    // settings.
    const alignHeadings = () => {

        const gridState = view.visualisation.instance.gridState[0];
        const { ColumnModels } = view.visualisation.instance.dataGrids[0].tabularData;

        ColumnModels.forEach(({ ColumnId }, index) =>
            gridState.setHeadingStyle([index], { alignment: getAlignment(ColumnId) }));
    };

    Continua.Grid.followDarkMode(() => view.visualisation, true);

    const createGrid = () => {

        view.visualisation = Ren.VisualisationCreator.createVisualisation({
            ...Continua.Grid.getOptions(true),
            dataSourceUri: DATA_SOURCE,
            targetElement: gridElement,
            dataGroupingSettingsGroup: DATA_SOURCE,
            gridStateGroup: DATA_SOURCE,
            simpleSearchColumns: ["track"],
            simpleSearchPlaceholder: "Search: artist or title",
            simpleFilterColumns: [
                { column: "verified", placeholder: "Verified or not" },
                { column: "outcome", placeholder: "All results" }
            ]
        });

        Ren.DataGroupingSettingsCollection.waitForDataGroupingSettings(
            DATA_SOURCE,
            view.visualisation.visualisationGuid,
            (settings) => {

                for (const { name, tooltip, show } of view.columns.COLUMNS) {

                    const column = settings.dataRows.columns[name] ??= {};

                    column.cellAlignment = getAlignment(name);

                    if (show) column.cellRenderer = "continuaTests-" + name;
                    if (tooltip) column.headingTooltip = tooltip;
                }
            });

        Continua.Grid.whenRendered(() => view.visualisation, () => {

            setColumnWidths();
            alignHeadings();
        });
    };

    const destroyGrid = () => {

        if (view.visualisation) {
            Ren.VisualisationCollection.destroyVisualisation(view.visualisation);
        }

        view.visualisation = null;
    };

    // The grid fits its rows to its own height, so it's told when the window changes it.
    const resizeObserver = new ResizeObserver(() => Ren.Messages.Requests.repaint.notify());

    resizeObserver.observe(gridElement);

    // Removes the grid from Ren, which would otherwise keep it once the window has closed.
    const remove = () => {

        resizeObserver.disconnect();
        destroyGrid();
    };

    return {
        remove,
        gridElement,
        fillCells,
        setData,
        updateData,
        createGrid,
        destroyGrid
    };
};
