/**
 * The library's grid of tracks, a Ren data grid.  Ren sorts it, and draws only the rows in view, as a library can have
 * tens of thousands.
 */
Continua.LibraryPanelGrid = (library) => {

    "use strict";

    const { h } = Continua.Elements;
    const { COLUMNS } = library.columns;

    const DATA_SOURCE = "ContinuaLibrary";
    const TEXT_ORDER = "continua-text-order";

    // Ren's own column of counts comes before the grid's.
    const getColumnIndex = (name) => COLUMNS.findIndex(column => column.name === name) + 1;

    const gridElement = h("div", { class: "continua-grid continua-library__grid", tabindex: "0", "aria-label": "Tracks" });

    let visualisation = null;

    // Whether the grid has been drawn with its sorting.  Ren announces its settings before then, without any.
    let isReady = false;

    // The rows the grid's data was made from, in its order, and what they were, to tell when they've changed.
    let rows = [];
    let rowsKey = null;

    // The indexes of the rows that the search keeps, or null for all of them.
    let includedIndexes = null;

    // The grid is another one for a playlist, as it has its own sorting and columns' widths.
    let sourceKind = null;

    // What each kind is sorted by: a playlist is in its own order until a column's heading is clicked.
    const sorts = { all: { name: "artist", isDescending: false }, playlist: null };

    const getDataGrid = () => visualisation?.instance?.dataGrids[0] ?? null;
    const getSettings = () => getDataGrid()?.dataGroupingSettings ?? null;

    // ---- Sorting ----

    // Ren sorts text by its characters' codes, with "abba" after "ZZ Top", so it's given each text's place in
    // alphabetical order to sort by instead.  Those that differ only by case or accents have the same place.
    const textOrder = new Map();

    Ren.Extensions.registerFormatFunction(TEXT_ORDER, "/** The place of a text in the library in alphabetical order. */\nreturn 0;",
        (value) => textOrder.get(value) ?? -1);

    const updateTextOrder = () => {

        const texts = new Set();

        for (const { type, getValue } of COLUMNS) {

            if (type === "string") rows.forEach(({ track }) => texts.add(getValue(track)));
        }

        const { compare } = library.query;
        const sorted = Array.from(texts).sort(compare);
        let place = 0;

        textOrder.clear();

        sorted.forEach((text, index) => {

            if (index && compare(sorted[index - 1], text)) place++;

            textOrder.set(text, place);
        });
    };

    // The headings and the menus sort through this, which Ren makes afresh with each grid.
    const useTextOrder = (settings) => {

        const { sortFilterGroup } = settings;

        sortFilterGroup.sort = (columnIndex, rowIndex, isDescending) => sortFilterGroup.sortWithCalcFunction(
            columnIndex, rowIndex, isDescending, COLUMNS[columnIndex - 1]?.type === "string" ? { name: TEXT_ORDER } : null);
    };

    const applySort = () => {

        const sort = sorts[sourceKind];

        if (sort) getSettings().sortFilterGroup.sort(getColumnIndex(sort.name), -1, sort.isDescending);
    };

    const rememberSort = () => {

        const sort = Ren.DataGridSimpleHeadings.getSort(getSettings());

        sorts[sourceKind] = sort && COLUMNS[sort.columnIndex - 1] ? { name: COLUMNS[sort.columnIndex - 1].name, isDescending: sort.isDescending } : null;
    };

    // ---- Searching ----

    const applySearch = () => {

        const settings = getSettings();

        if (!settings) return;

        const TYPE = "includeRowIndexes";
        const predicates = settings.getRowFilterPredicates();
        const current = predicates.find(({ type }) => type === TYPE)?.rowIndexes ?? null;

        if (current?.join() === includedIndexes?.join()) return;

        const others = predicates.filter(({ type }) => type !== TYPE);

        // Ren takes an empty list as no filter, so there's an index that no row has.
        if (includedIndexes) others.push({ type: TYPE, rowIndexes: includedIndexes.length ? includedIndexes : [-1] });

        settings.sortFilterGroup.setRowFilterPredicates(others);
    };

    const setSearch = () => {

        const isIncluded = library.query.getFilter();

        includedIndexes = isIncluded ? rows.flatMap((row, index) => isIncluded(row) ? [index] : []) : null;
        applySearch();
    };

    // ---- The rows shown ----

    /**
     * Gets the indexes of the rows shown, in the order they're shown in.
     */
    const getShownIndexes = () => {

        const settings = getSettings();

        if (!settings) return includedIndexes ?? rows.map((row, index) => index);

        return settings.rowYIndexes.slice(1).map(r => r - 1).filter(index => index >= 0 && index < rows.length);
    };

    Ren.Messages.Events.dataGroupingSettingsChanged.handle((settings) => {

        if (!isReady || settings !== getSettings()) return;

        rememberSort();
        library.showRows(getShownIndexes().map(index => rows[index]));
    });

    // ---- The rows' looks ----

    // Ren's cells are in no element of their row's, but have its number in a class, so what a whole row looks
    // like is said by style rules.
    const rowStyles = h("style", {});

    let selectedIndex = null;
    let hoveredIndex = null;

    // Gets a value indicating whether a range of cells is selected, to be copied, which is shown in place of the
    // selected row.
    const isRangeSelected = () => !!getDataGrid()?.cellSelection.areMultipleCellsSelected();

    const updateRowStyles = () => {

        const state = Continua.Player.getState();
        const playingIds = [state.current?.trackId, state.incoming?.trackId].filter(Boolean);
        const getSelector = (index) => ".continua-library__grid .ren-visualisation .ren-data-grid__cell.ren-r-" + (index + 1);
        const shownIndex = isRangeSelected() ? null : selectedIndex;
        const styles = [];

        if (shownIndex !== null) styles.push(getSelector(shownIndex) + " { background-color: var(--continua-selected) !important; }");

        for (const index of [shownIndex, hoveredIndex]) {

            if (index !== null) styles.push(getSelector(index) + " .continua-library__buttons { opacity: 1; }");
        }

        if (playingIds.length) {

            rows.forEach(({ track }, index) => {

                if (playingIds.includes(track.id)) styles.push(getSelector(index) + " .continua-library__cell { color: var(--continua-accent-text); font-weight: 600; }");
            });
        }

        const text = styles.join("\n");

        if (rowStyles.textContent !== text) rowStyles.textContent = text;
    };

    Ren.Messages.Events.selectedValuesChanged.handle((dataGridGuid) => {

        if (dataGridGuid !== getDataGrid()?.dataGridGuid) return;

        updateRowStyles();
        getDataGrid().cellSelection.updateRowHover();
    });

    // ---- Cells ----

    const fillCell = (cell) => {

        const row = rows[cell.dataset.row];

        if (!row) return;

        const isAvailable = Continua.Library.isAvailable(row.track.id);

        cell.classList.toggle("continua-library__cell--unavailable", !isAvailable);
        cell.title = isAvailable ? "" : "This track's folder isn't connected";

        // The buttons are always the same, and a click would be lost if they were replaced during it.
        if (cell.dataset.column === "actions" && cell.firstChild) return;

        cell.replaceChildren(...COLUMNS.find(({ name }) => name === cell.dataset.column).show(row));
    };

    const fillCells = (selector) => gridElement.querySelectorAll(".continua-library__cell" + (selector || "")).forEach(fillCell);

    for (const { name } of COLUMNS) {

        Ren.Extensions.registerCellRenderer("continuaLibrary-" + name, ({ rowIndex, isGroupRow }) => {

            if (isGroupRow) return null;

            const cell = h("div", { class: "continua-library__cell", "data-column": name, "data-row": rowIndex, draggable: "true" });

            fillCell(cell);

            // The track's own menu, rather than Ren's for a cell.
            Ren.IsolateContextMenu(cell);
            Ren.AddContextMenuItems(cell, () => library.menu.getItems(rows[rowIndex]));

            return cell;
        });
    }

    // What's copied from the cells, as they show it rather than as the seconds, say, that they're sorted by.
    for (const { name, format } of COLUMNS) {

        if (!format) continue;

        Ren.Extensions.registerFormatFunction("continua-library-" + name, "/** The text of a track's " + name + ". */\nreturn value;",
            (value) => value ? format(value) : "");
    }

    // ---- Columns' widths ----

    let shownWidths = null;

    // Fills the grid's width, unless a column has been widened by hand.
    const setColumnWidths = () => {

        const gridState = getDataGrid()?.gridState;

        if (!gridState || !gridElement.clientWidth) return;
        if (shownWidths && Array.from(shownWidths).some(([index, width]) => gridState.columnWidths[index] !== width)) return;

        const getMinWidth = ({ name, minWidth }) => name === "actions" && sourceKind === "playlist" ? minWidth + 28 : minWidth;
        const fixedWidth = COLUMNS.filter(({ share }) => !share).reduce((total, column) => total + getMinWidth(column), 0);
        const shares = COLUMNS.reduce((total, { share }) => total + (share || 0), 0);

        // Less the scroll bar's.
        const sharedWidth = gridElement.clientWidth - fixedWidth - 24;

        shownWidths = new Map(COLUMNS.map((column, index) =>
            [index + 1, column.share ? Math.max(column.minWidth, Math.floor(sharedWidth * column.share / shares)) : getMinWidth(column)]));

        gridState.setColumnWidths(shownWidths);
    };

    // ---- The grid ----

    const getViewport = () => gridElement.querySelector(".ren-grid-set__viewport");

    const setData = () => {

        updateTextOrder();

        const collection = Ren.DataSourcesAdapter_ArrayOfObjects.adaptResponse({
            columns: COLUMNS.map(({ name, heading, type }) => ({ name, heading, type })),
            rows: rows.map(({ track }) => Object.fromEntries(COLUMNS.map(({ name, getValue }) => [name, getValue(track)])))
        }, DATA_SOURCE, "Tracks");

        Ren.DataSources_ProduceDataSource.produceDataSourceFromTabularDataSetCollection(collection, DATA_SOURCE);
    };

    const onRendered = () => {

        useTextOrder(getSettings());

        // The colour of the row pointed at would hide which of its cells are in the range.
        getDataGrid().cellSelection.setIsRowHighlighted(isRangeSelected);
        setColumnWidths();
        applySort();
        applySearch();
        isReady = true;
        updateRowStyles();
        library.showRows(getShownIndexes().map(index => rows[index]));
    };

    const createGrid = () => {

        const settingsGroup = DATA_SOURCE + "-" + sourceKind;

        isReady = false;
        shownWidths = null;

        visualisation = Ren.VisualisationCreator.createVisualisation({
            // The selected row is shown by this file's own style rules, so that the arrow keys can move it.
            ...Continua.Grid.getOptions(false),
            dataSourceUri: DATA_SOURCE,
            targetElement: gridElement,
            dataGroupingSettingsGroup: settingsGroup,
            gridStateGroup: settingsGroup
        });

        Ren.DataGroupingSettingsCollection.waitForDataGroupingSettings(settingsGroup, visualisation.visualisationGuid, (settings) => {

            for (const { name, format } of COLUMNS) {

                const column = settings.dataRows.columns[name] ??= {};

                column.cellRenderer = "continuaLibrary-" + name;

                if (format) column.valueFormatFunction = [{ name: "continua-library-" + name }];
            }
        });

        Continua.Grid.whenRendered(() => visualisation, onRendered);
    };

    // Draws the grid again from its new data, scrolled to where it was.
    const recreateGrid = () => {

        const viewport = getViewport();
        const { scrollLeft, scrollTop } = viewport ?? { scrollLeft: 0, scrollTop: 0 };

        Continua.Grid.whenRendered(() => visualisation, () => {

            onRendered();

            // Ren sizes the rows in the next frame.
            requestAnimationFrame(() => requestAnimationFrame(() => getViewport()?.scrollTo(scrollLeft, scrollTop)));
        });

        isReady = false;
        visualisation.recreate();
    };

    const destroyGrid = () => {

        if (visualisation) Ren.VisualisationCollection.destroyVisualisation(visualisation);

        visualisation = null;
        isReady = false;
    };

    // Tempos are found one by one as the library's analysed, so they're put in the grid's data as it stands.
    const updateBpms = () => {

        const dataGrid = getDataGrid();

        if (!dataGrid) return;

        const bpmIndex = getColumnIndex("bpm");
        let isChanged = false;

        rows.forEach(({ track }, index) => {

            const values = dataGrid.tabularData.RowModels[index].CV;
            const bpm = library.columns.getBpm(track);

            if (values[bpmIndex] === bpm) return;

            values[bpmIndex] = bpm;
            isChanged = true;
        });

        if (isChanged && sorts[sourceKind]?.name === "bpm") applySort();
    };

    /**
     * Shows what the library now has.  The grid's only drawn again if its rows have changed.
     */
    const update = () => {

        const selectedId = rows[selectedIndex]?.track.id;
        const newRows = library.query.getRows();
        const kind = library.source === "all" ? "all" : "playlist";
        const key = JSON.stringify([library.source, newRows.map(({ track }) => [track.id, track.title, track.artist, track.album, track.genre, track.duration])]);
        const isChanged = key !== rowsKey;

        rows = newRows;
        rowsKey = key;

        if (isChanged) {

            const index = selectedId ? rows.findIndex(({ track }) => track.id === selectedId) : -1;

            selectedIndex = index === -1 ? null : index;
            hoveredIndex = null;
        }

        if (kind !== sourceKind || !rows.length) destroyGrid();

        sourceKind = kind;

        if (rows.length && !visualisation) {

            setData();
            createGrid();
        }
        else if (rows.length && isChanged) {

            setData();
            recreateGrid();
        }
        else {

            updateBpms();
            fillCells();
        }

        setSearch();
        updateRowStyles();
        library.showRows(getShownIndexes().map(index => rows[index]));
    };

    // ---- The mouse and keys ----

    const getRowIndex = (target) => {

        const cell = target.closest?.(".ren-data-grid__cell:not(.ren-h)");
        const match = cell && /\bren-r-(\d+)\b/.exec(cell.className);
        const index = match ? parseInt(match[1], 10) - 1 : -1;

        return rows[index] ? index : null;
    };

    // Tells Ren that a cell was clicked, which is where a range starts, and ends any range there was.
    const clickRenCell = (element) => {

        for (const type of ["mousedown", "mouseup"]) {

            element?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
        }
    };

    // Shift+click selects the range of cells from the one last clicked, and Ctrl+click adds a cell, both by Ren,
    // which also copies them on Ctrl+C.  Any other press is kept from Ren, which would select cells as the mouse
    // is dragged, rather than drag the track, so it's only told of a click.
    gridElement.addEventListener("mousedown", (event) => {

        if (!event.isTrusted || event.button !== 0 || getRowIndex(event.target) === null) return;

        if (event.shiftKey || event.ctrlKey) {

            // Ren keeps the press from doing this itself.
            if (!event.target.closest("button")) gridElement.focus({ preventScroll: true });

            return;
        }

        event.stopPropagation();
        clickRenCell(event.target);
    }, true);

    gridElement.addEventListener("click", (event) => {

        const index = getRowIndex(event.target);

        if (index === null || event.shiftKey || event.ctrlKey) return;

        selectedIndex = index;
        updateRowStyles();
    });

    // Kept from Ren, which would show the row's values in a window.
    gridElement.addEventListener("dblclick", (event) => {

        const index = getRowIndex(event.target);

        if (index === null) return;

        event.stopPropagation();

        if (event.shiftKey || event.ctrlKey || event.target.closest("button")) return;

        Continua.Player.playNow(rows[index].track.id);
    }, true);

    gridElement.addEventListener("dragstart", (event) => {

        const index = getRowIndex(event.target);

        if (index === null) return;

        event.dataTransfer.setData("text/x-continua-track", rows[index].track.id);
        event.dataTransfer.effectAllowed = "copy";
    });

    const setHovered = (index) => {

        if (index === hoveredIndex) return;

        hoveredIndex = index;
        updateRowStyles();
    };

    gridElement.addEventListener("mouseover", (event) => setHovered(getRowIndex(event.target)));
    gridElement.addEventListener("mouseleave", () => setHovered(null));

    const scrollToRow = (position) => {

        const viewport = getViewport();
        const { ROW_HEIGHT } = Continua.Grid;

        // The headings are over the top of the rows.
        const top = position * ROW_HEIGHT;
        const bottom = top + ROW_HEIGHT * 2 + 4;

        if (top < viewport.scrollTop) viewport.scrollTop = top;
        else if (bottom > viewport.scrollTop + viewport.clientHeight) viewport.scrollTop = bottom - viewport.clientHeight;
    };

    // Enter plays the selected track; the arrow keys move the selection.
    gridElement.addEventListener("keydown", (event) => {

        if (event.target.closest("button") || !getSettings()) return;

        if (event.key === "Enter" && selectedIndex !== null && !isRangeSelected()) {

            Continua.Player.playNow(rows[selectedIndex].track.id);
        }
        else if (event.key === "ArrowDown" || event.key === "ArrowUp") {

            event.preventDefault();

            const shownIndexes = getShownIndexes();

            if (!shownIndexes.length) return;

            const position = shownIndexes.indexOf(selectedIndex) + (event.key === "ArrowDown" ? 1 : -1);
            const next = Math.max(0, Math.min(shownIndexes.length - 1, position));

            selectedIndex = shownIndexes[next];
            clickRenCell(gridElement.querySelector(".continua-library__cell[data-row='" + selectedIndex + "']") ?? gridElement.querySelector(".continua-library__cell"));
            updateRowStyles();
            scrollToRow(next);
        }
    });

    // ---- Changes elsewhere ----

    // Which tracks can be matched to the playing one changes with its tempo.
    let playingTempo = null;

    const showPlaying = () => {

        const { current } = Continua.Player.getState();
        const tempo = current ? current.trackId + ":" + current.tempo : null;

        updateRowStyles();

        if (tempo === playingTempo) return;

        playingTempo = tempo;
        fillCells("[data-column=bpm]");
    };

    Continua.Grid.followDarkMode(() => visualisation, false);

    new ResizeObserver(() => {

        setColumnWidths();
        Ren.Messages.Requests.repaint.notify();
    }).observe(gridElement);

    return {
        gridElement,
        rowStyles,
        update,
        setSearch,
        showPlaying
    };
};
