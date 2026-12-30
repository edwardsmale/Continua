/**
 * The library's search box and choice of genre.
 */
Continua.LibraryPanelFilters = (library) => {

    "use strict";

    const { h } = Continua.Elements;

    const search = h(
        "input",
        {
            type: "search",
            class: "continua-search",
            placeholder: "Search: title, artist, album, genre, or a BPM such as 120-128",
            "aria-label": "Search the library",
            onInput: () => { library.searchText = search.value; library.grid.setSearch(); }
        });

    const genreSelect = h(
        "select",
        {
            class: "continua-genre",
            "aria-label": "Genre",
            onChange: () => { library.genre = genreSelect.value; library.grid.setSearch(); }
        });

    const renderGenres = () => {

        const trackGenres = Continua.Library.getTracks().map(track => track.genre).filter(Boolean);
        const genres = Array.from(new Set(trackGenres)).sort();
        const chosen = library.genre;

        genreSelect.innerHTML = "";
        genreSelect.append(h("option", { value: "" }, "All genres"));

        for (const name of genres) {
            genreSelect.append(h("option", { value: name, selected: name === chosen }, name));
        }
    };

    return { search, genreSelect, renderGenres };
};
