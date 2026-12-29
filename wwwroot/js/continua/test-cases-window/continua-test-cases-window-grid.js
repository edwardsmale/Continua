/**
 * The grid of test cases, a Ren data grid.
 */
Continua.TestCasesWindowGrid = (view) => {

    "use strict";

    const { h } = Continua.Elements;

    const gridElement = h("div", { class: "continua-tests__grid" });

    const DATA_SOURCE = "ContinuaTestCases";
    // As the library's rows are.
    const ROW_HEIGHT = 32;

    const fillCell = (cell) => {

        const testCase = view.shown.get(cell.dataset.trackId);
        const column = view.columns.COLUMNS.find(({ name }) => name === cell.dataset.column);

        if (testCase) cell.replaceChildren(column.show(view.rendering.getTest(testCase)));
    };

    for (const { name, show } of view.columns.COLUMNS) {

        if (!show) continue;

        Ren.Extensions.registerCellRenderer("continuaTests-" + name, ({ rowVals, isGroupRow }) => {

            if (isGroupRow) return null;

            const cell = h("span", { class: "continua-tests__cell", "data-column": name, "data-track-id": rowVals["Track ID"] });

            fillCell(cell);

            return cell;
        });
    }

    const setData = (tests) => {

        const collection = Ren.DataSourcesAdapter_ArrayOfObjects.adaptResponse({
            columns: view.columns.COLUMNS.map(({ name, heading, type, format }) => ({ name, heading, type, format })),
            rows: tests.map(test => Object.fromEntries(view.columns.COLUMNS.map(({ name, getValue }) => [name, getValue(test)])))
        }, DATA_SOURCE, "Test cases");

        for (const columnModel of collection.TabularDataSets[0].TabularDatas[0].ColumnModels) {

            if (view.columns.COLUMNS.find(({ name }) => name === columnModel.ColumnId)?.isHidden) columnModel.Visible = false;
        }

        Ren.DataSources_ProduceDataSource.produceDataSourceFromTabularDataSetCollection(collection, DATA_SOURCE);
    };

    // Once, so that columns widened by hand stay as they are: wide enough for what the cells show, with
    // the track's name taking the rest of the window.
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

            const width = Math.max(gridState.columnWidths[index], view.columns.COLUMNS.find(({ name }) => name === ColumnId).minWidth);

            widths.set(index, width);
            total += width;
        });

        widths.set(trackIndex, Math.max(160, gridElement.clientWidth - total - gridState.rowHeadingWidth - 24));
        gridState.setColumnWidths(widths);
    };

    // The track's name is on the left, and everything else centred.
    const getAlignment = (columnName) => columnName === "track" ? "left" : "centre";

    // The headings', which Ren keeps with the columns' widths.  The cells' are in the data grouping settings.
    const alignHeadings = () => {

        const gridState = view.visualisation.instance.gridState[0];
        const { ColumnModels } = view.visualisation.instance.dataGrids[0].tabularData;

        ColumnModels.forEach(({ ColumnId }, index) => gridState.setHeadingStyle([index], { alignment: getAlignment(ColumnId) }));
    };

    // The library's colours for every other row and the selected one.  Ren needs the colours themselves,
    // not CSS variables, so they're read again when dark mode changes.
    const getRowColours = () => {

        const styles = getComputedStyle(document.body);
        const getColour = (name) => styles.getPropertyValue("--continua-" + name).trim();

        return {
            alternateRowBackgrounds: { first: null, second: getColour("odd") },
            clickedRowBackground: getColour("selected")
        };
    };

    Continua.Events.continuaDarkModeChanged.handle(() => {

        if (view.visualisation) Ren.DataGridRowColours.setSettings(view.visualisation, getRowColours());
    });

    const createGrid = () => {

        view.visualisation = Ren.VisualisationCreator.createVisualisation({
            visualisationTypeName: "GridSet",
            dataSourceUri: DATA_SOURCE,
            targetElement: gridElement,
            dataGroupingSettingsGroup: DATA_SOURCE,
            gridStateGroup: DATA_SOURCE,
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
            // Looks like the library's list: plain headings that sort when clicked, no gridlines, and
            // clicking a row picks out the row rather than a cell.
            simpleColumnHeadings: true,
            showVerticalGridlines: false,
            showHorizontalGridlines: false,
            headingFontStyle: "font-size: 0.8rem",
            selectClickedCell: false,
            simpleSearchColumns: ["track"],
            simpleSearchPlaceholder: "Search: artist or title",
            simpleFilterColumns: [
                { column: "verified", placeholder: "Verified or not" },
                { column: "outcome", placeholder: "All results" }
            ],
            ...getRowColours()
        });

        Ren.DataGroupingSettingsCollection.waitForDataGroupingSettings(DATA_SOURCE, view.visualisation.visualisationGuid, (settings) => {

            for (const { name, tooltip, show } of view.columns.COLUMNS) {

                const column = settings.dataRows.columns[name] ??= {};

                column.cellAlignment = getAlignment(name);

                if (show) column.cellRenderer = "continuaTests-" + name;
                if (tooltip) column.headingTooltip = tooltip;
            }
        });

        Ren.Messages.Events.visualisationRendered.handle(() => {

            if (!view.visualisation?.isRendered) return;

            setColumnWidths();
            alignHeadings();

            return false;
        });
    };

    // Draws the grid again from its new data, scrolled to where it was.  Ren keeps its sorting, filters and columns.
    const recreateGrid = () => {

        const getViewport = () => gridElement.querySelector(".ren-grid-set__viewport");
        const { scrollLeft, scrollTop } = getViewport();

        Ren.Messages.Events.visualisationRendered.handle(() => {

            if (!view.visualisation?.isRendered) return;

            // Ren sizes the rows in the next frame.
            requestAnimationFrame(() => requestAnimationFrame(() => getViewport()?.scrollTo(scrollLeft, scrollTop)));

            return false;
        });

        view.visualisation.recreate();
    };

    const destroyGrid = () => {

        if (view.visualisation) Ren.VisualisationCollection.destroyVisualisation(view.visualisation);

        view.visualisation = null;
        view.shownData = null;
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
        fillCell,
        setData,
        createGrid,
        recreateGrid,
        destroyGrid
    };
};
