/**
 * The library's grid of tracks, a Ren data grid.  Ren sorts it, and draws only the rows in view, as
 * a library can have tens of thousands.
 */
Continua.LibraryPanelGrid = (library) => {

    "use strict";

    const { h } = Continua.Elements;
    const { COLUMNS } = library.columns;

    const DATA_SOURCE = "ContinuaLibrary";

    // What tells the grid's rows apart, which isn't shown.
    const KEY_COLUMN = {
        name: "key",
        heading: "Key",
        type: "string",
        isHidden: true,
        getValue: ({ key }) => key
    };

    const DATA_COLUMNS = [
        ...COLUMNS.map(column => ({ ...column, getValue: ({ track }) => column.getValue(track) })),
        KEY_COLUMN
    ];

    // Ren's own column of counts comes before the grid's.
    const getColumnIndex = (name) => COLUMNS.findIndex(column => column.name === name) + 1;

    const gridElement = h(
        "div",
        {
            class: "continua-grid continua-library__grid",
            tabindex: "0",
            "aria-label": "Tracks"
        });

    let visualisation = null;

    // Whether the grid has been drawn with its sorting.  Ren announces its settings before then,
    // without any.
    let isReady = false;

    // The rows, by key, in the order the grid's data has them in. A row stays the same object while
    // it's in the list, so that what was made from it can tell what it is now.
    let rows = new Map();

    // The keys of the rows that the search keeps, or null for all of them.
    let includedKeys = null;

    // The grid is another one for a playlist, as it has its own sorting and columns' widths.
    let sourceKind = null;

    // What each kind is sorted by: a playlist is in its own order until a column's heading is
    // clicked.
    const sorts = { all: { name: "artist", isDescending: false }, playlist: null };

    const getDataGrid = () => visualisation?.instance?.dataGrids[0] ?? null;
    const getSettings = () => getDataGrid()?.dataGroupingSettings ?? null;

    // ---- Sorting ----

    const applySort = () => {

        const sort = sorts[sourceKind];

        if (sort) {
            getSettings().sortFilterGroup.sort(getColumnIndex(sort.name), -1, sort.isDescending);
        }
    };

    const rememberSort = () => {

        const sort = Ren.DataGridSimpleHeadings.getSort(getSettings());

        sorts[sourceKind] = sort && COLUMNS[sort.columnIndex - 1]
            ? { name: COLUMNS[sort.columnIndex - 1].name, isDescending: sort.isDescending }
            : null;
    };

    // ---- Searching ----

    // Gets a value indicating whether two lists have the same keys, whatever their order.
    const hasSameKeys = (keys, otherKeys) => {

        if (keys.length !== otherKeys.length) return false;

        const found = new Set(keys);

        return otherKeys.every(key => found.has(key));
    };

    const applySearch = () => {

        const settings = getSettings();

        if (!settings) return;

        const TYPE = "includeRowKeys";
        const predicates = settings.getRowFilterPredicates();
        const current = predicates.find(({ type }) => type === TYPE)?.rowKeys ?? null;

        const isSame = current && includedKeys
            ? hasSameKeys(current, includedKeys)
            : current === includedKeys;

        if (isSame) return;

        const others = predicates.filter(({ type }) => type !== TYPE);

        if (includedKeys) others.push({ type: TYPE, rowKeys: includedKeys });

        settings.sortFilterGroup.setRowFilterPredicates(others);
    };

    const updateIncludedKeys = () => {

        const isIncluded = library.query.getFilter();

        includedKeys = isIncluded
            ? Array.from(rows.values()).filter(isIncluded).map(({ key }) => key)
            : null;
    };

    const setSearch = () => {

        updateIncludedKeys();
        applySearch();
    };

    // ---- The rows shown ----

    /**
     * Gets the rows shown, in the order they're shown in.
     */
    const getShownRows = () => {

        const keys = isReady
            ? getDataGrid().getShownRowKeys()
            : includedKeys ?? Array.from(rows.keys());

        // The grid can still have a row that's just gone.
        return keys.map(key => rows.get(key)).filter(Boolean);
    };

    Ren.Messages.Events.dataGroupingSettingsChanged.handle((settings) => {

        if (!isReady || settings !== getSettings()) return;

        rememberSort();
        library.showRows(getShownRows());
    });

    // The grid has drawn what update gave it.
    Ren.Messages.Events.dataGridDataChanged.handle((dataGridGuid) => {

        if (!isReady || dataGridGuid !== getDataGrid().dataGridGuid) return;

        applySearch();
        library.showRows(getShownRows());
    });

    // ---- The rows' looks ----

    // Ren's cells are in no element of their row's, but what's in each says which row and track
    // it's for, so what a whole row looks like is said by style rules.
    const rowStyles = h("style", {});

    let selectedKey = null;
    let hoveredKey = null;

    // Gets a value indicating whether a range of cells is selected, to be copied, which is shown in
    // place of the selected row.
    const isRangeSelected = () => !!getDataGrid()?.cellSelection.areMultipleCellsSelected();

    const updateRowStyles = () => {

        const state = Continua.Player.getState();
        const playingIds = [state.current?.trackId, state.incoming?.trackId].filter(Boolean);
        const getSelector = (name, value) => ".continua-library__cell[data-" + name + "=\"" +
            CSS.escape(value) + "\"]";
        const shownKey = isRangeSelected() ? null : selectedKey;
        const styles = [];

        if (shownKey !== null) {
            styles.push(".continua-library__grid .ren-visualisation .ren-data-grid__cell:has(> " +
                getSelector("key", shownKey) +
                ") { background-color: var(--continua-selected) !important; }");
        }

        for (const key of [shownKey, hoveredKey]) {

            if (key !== null) {
                styles.push(".continua-library__grid " + getSelector("key", key) +
                    " .continua-library__buttons { opacity: 1; }");
            }
        }

        for (const id of playingIds) {
            styles.push(".continua-library__grid .ren-visualisation .ren-data-grid__cell " +
                getSelector("track-id", id) +
                " { color: var(--continua-accent-text); font-weight: 600; }");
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

        const row = rows.get(cell.dataset.key);

        if (!row) return;

        const isAvailable = Continua.Library.isAvailable(row.track.id);

        cell.classList.toggle("continua-library__cell--unavailable", !isAvailable);
        cell.title = isAvailable ? "" : "This track's folder isn't connected";

        // The buttons are always the same, and a click would be lost if they were replaced during
        // it.
        if (cell.dataset.column === "actions" && cell.firstChild) return;

        const filled = cell.cloneNode(false);

        filled.append(...COLUMNS.find(({ name }) => name === cell.dataset.column).show(row));

        // Left alone if it's the same, as most are each time the library changes.
        if (!filled.isEqualNode(cell)) cell.replaceChildren(...filled.childNodes);
    };

    const fillCells = (selector) =>
        gridElement.querySelectorAll(".continua-library__cell" + (selector || ""))
            .forEach(fillCell);

    for (const { name } of COLUMNS) {

        Ren.Extensions.registerCellRenderer(
            "continuaLibrary-" + name,
            ({ rowVals, isGroupRow }) => {

                const row = isGroupRow ? null : rows.get(rowVals[KEY_COLUMN.heading]);

                if (!row) return null;

                const cell = h(
                    "div",
                    {
                        class: "continua-library__cell",
                        "data-column": name,
                        "data-key": row.key,
                        "data-track-id": row.track.id,
                        draggable: "true"
                    });

                fillCell(cell);

                // The track's own menu, rather than Ren's for a cell.
                Ren.IsolateContextMenu(cell);
                Ren.AddContextMenuItems(cell, () => library.menu.getItems(row));

                return cell;
            });
    }

    // What's copied from the cells, as they show it rather than as the seconds, say, that they're
    // sorted by.
    for (const { name, formatText } of COLUMNS) {

        if (!formatText) continue;

        Ren.Extensions.registerFormatFunction(
            "continua-library-" + name,
            "/** The text of a track's " + name + ". */\nreturn value;",
            (value) => value ? formatText(value) : "");
    }

    // ---- Columns' widths ----

    let shownWidths = null;

    // Fills the grid's width, unless a column has been widened by hand.
    const setColumnWidths = () => {

        const gridState = getDataGrid()?.gridState;

        if (!gridState || !gridElement.clientWidth) return;

        if (shownWidths && Array.from(shownWidths).some(([index, width]) =>
            gridState.columnWidths[index] !== width)) {

            return;
        }

        const getMinWidth = ({ name, minWidth }) => name === "actions" && sourceKind === "playlist"
            ? minWidth + 28
            : minWidth;
        const fixedWidth = COLUMNS.filter(({ share }) => !share)
            .reduce((total, column) => total + getMinWidth(column), 0);
        const shares = COLUMNS.reduce((total, { share }) => total + (share || 0), 0);

        // Less the scroll bar's.
        const sharedWidth = gridElement.clientWidth - fixedWidth - 24;

        shownWidths = new Map(COLUMNS.map((column, index) =>
            [
                index + 1,
                column.share
                    ? Math.max(column.minWidth, Math.floor(sharedWidth * column.share / shares))
                    : getMinWidth(column)
            ]));

        gridState.setColumnWidths(shownWidths);
    };

    // ---- The grid ----

    const getViewport = () => gridElement.querySelector(".ren-grid-set__viewport");

    const onRendered = () => {

        // The colour of the row pointed at would hide which of its cells are in the range.
        getDataGrid().cellSelection.setIsRowHighlighted(isRangeSelected);
        setColumnWidths();
        applySort();
        applySearch();
        isReady = true;
        updateRowStyles();
        library.showRows(getShownRows());
    };

    const createGrid = () => {

        const settingsGroup = DATA_SOURCE + "-" + sourceKind;

        isReady = false;
        shownWidths = null;

        Continua.Grid.setData(
            DATA_SOURCE,
            "Tracks",
            KEY_COLUMN.name,
            DATA_COLUMNS,
            Array.from(rows.values()));

        visualisation = Ren.VisualisationCreator.createVisualisation({
            // The selected row is shown by this file's own style rules, so that the arrow keys can
            // move it.
            ...Continua.Grid.getOptions(false),
            dataSourceUri: DATA_SOURCE,
            targetElement: gridElement,
            dataGroupingSettingsGroup: settingsGroup,
            gridStateGroup: settingsGroup
        });

        Ren.DataGroupingSettingsCollection.waitForDataGroupingSettings(
            settingsGroup,
            visualisation.visualisationGuid,
            (settings) => {

                for (const { name, formatText } of COLUMNS) {

                    const column = settings.dataRows.columns[name] ??= {};

                    column.cellRenderer = "continuaLibrary-" + name;


                    if (formatText) {
                        column.valueFormatFunction = [{ name: "continua-library-" + name }];
                    }
                }
            });

        Continua.Grid.whenRendered(() => visualisation, onRendered);
    };

    const destroyGrid = () => {

        if (visualisation) Ren.VisualisationCollection.destroyVisualisation(visualisation);

        visualisation = null;
        isReady = false;
    };

    /**
     * Shows what the library now has.
     */
    const update = () => {

        const oldRows = rows;
        const newRows = library.query.getRows();
        const kind = library.source === "all" ? "all" : "playlist";

        rows =
            new Map(newRows.map(row => [row.key, Object.assign(oldRows.get(row.key) ?? {}, row)]));

        if (!rows.has(selectedKey)) selectedKey = null;
        if (!rows.has(hoveredKey)) hoveredKey = null;

        updateIncludedKeys();

        if (kind !== sourceKind || !rows.size) destroyGrid();

        sourceKind = kind;

        if (rows.size && !visualisation) {
            createGrid();
        }
        else if (rows.size) {

            // The search is applied once the grid has any changes, as it may be waiting for the
            // mouse button to be let go.
            if (!Continua.Grid.updateData(DATA_SOURCE, DATA_COLUMNS, Array.from(rows.values()))) {
                applySearch();
            }

            // What some cells show isn't in the data, such as whether the track's folder is
            // connected.
            fillCells();
        }

        updateRowStyles();
        library.showRows(getShownRows());
    };

    // ---- The mouse and keys ----

    // Gets the row an element's in, or null if it's in none, such as a heading.
    const getRow = (element) => rows.get(getDataGrid()?.getRowKey(element)) ?? null;

    // Tells Ren that a cell was clicked, which is where a range starts, and ends any range there
    // was.
    const clickRenCell = (element) => {

        for (const type of ["mousedown", "mouseup"]) {
            element?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
        }
    };

    // Shift+click selects the range of cells from the one last clicked, and Ctrl+click adds a cell,
    // both by Ren, which also copies them on Ctrl+C.  Any other press is kept from Ren, which would
    // select cells as the mouse is dragged, rather than drag the track, so it's only told of a
    // click.
    gridElement.addEventListener(
        "mousedown",
        (event) => {

            if (!event.isTrusted || event.button !== 0 || !getRow(event.target)) return;

            if (event.shiftKey || event.ctrlKey) {

                // Ren keeps the press from doing this itself.
                if (!event.target.closest("button")) gridElement.focus({ preventScroll: true });

                return;
            }

            event.stopPropagation();
            clickRenCell(event.target);
        },
        true);

    gridElement.addEventListener("click", (event) => {

        const row = getRow(event.target);

        if (!row || event.shiftKey || event.ctrlKey) return;

        selectedKey = row.key;
        updateRowStyles();
    });

    // Kept from Ren, which would show the row's values in a window.
    gridElement.addEventListener(
        "dblclick",
        (event) => {

            const row = getRow(event.target);

            if (!row) return;

            event.stopPropagation();

            if (event.shiftKey || event.ctrlKey || event.target.closest("button")) return;

            Continua.Player.playNow(row.track.id);
        },
        true);

    gridElement.addEventListener("dragstart", (event) => {

        const row = getRow(event.target);

        if (!row) return;

        event.dataTransfer.setData("text/x-continua-track", row.track.id);
        event.dataTransfer.effectAllowed = "copy";
    });

    const setHovered = (key) => {

        if (key === hoveredKey) return;

        hoveredKey = key;
        updateRowStyles();
    };

    gridElement.addEventListener(
        "mouseover",
        (event) => setHovered(getRow(event.target)?.key ?? null));
    gridElement.addEventListener("mouseleave", () => setHovered(null));

    const scrollToRow = (position) => {

        const viewport = getViewport();
        const { ROW_HEIGHT } = Continua.Grid;

        // The headings are over the top of the rows.
        const top = position * ROW_HEIGHT;
        const bottom = top + ROW_HEIGHT * 2 + 4;

        if (top < viewport.scrollTop) {
            viewport.scrollTop = top;
        }
        else if (bottom > viewport.scrollTop + viewport.clientHeight) {
            viewport.scrollTop = bottom - viewport.clientHeight;
        }
    };

    // Enter plays the selected track; the arrow keys move the selection.
    gridElement.addEventListener("keydown", (event) => {

        if (event.target.closest("button") || !getSettings()) return;

        if (event.key === "Enter" && selectedKey !== null && !isRangeSelected()) {
            Continua.Player.playNow(rows.get(selectedKey).track.id);
        }
        else if (event.key === "ArrowDown" || event.key === "ArrowUp") {

            event.preventDefault();

            const shownRows = getShownRows();

            if (!shownRows.length) return;

            const position = shownRows.findIndex(({ key }) => key === selectedKey) +
                (event.key === "ArrowDown" ? 1 : -1);
            const next = Math.max(0, Math.min(shownRows.length - 1, position));

            selectedKey = shownRows[next].key;
            clickRenCell(gridElement.querySelector(".continua-library__cell[data-key=\"" +
                CSS.escape(selectedKey) +
                "\"]") ?? gridElement.querySelector(".continua-library__cell"));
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
