/**
 * The music folders, down the side of the library, and the switch for analysing them in the
 * background.
 */
Continua.LibraryPanelFolders = () => {

    "use strict";

    const { h, icon, iconButton, showError } = Continua.Elements;

    const folderList = h("div", { class: "continua-folders" });

    const backgroundToggle = h(
        "input",
        {
            type: "checkbox",
            onChange: () => Continua.AnalysisQueue.setBackgroundEnabled(backgroundToggle.checked)
        });

    const removeFolderButton = (folder) =>
        iconButton(
            "remove",
            "Take " + folder.name + " out of the library",
            () => {

                Ren.PopupConfirm(
                    "Take " + folder.name + " out of the library?  Its files aren't touched.",
                    "Remove folder",
                    () => Continua.LibraryFolders.removeFolder(folder.id));
            },
            "continua-icon-button--small");

    const renderFolders = () => {

        folderList.innerHTML = "";

        const needing = Continua.Library.getFoldersNeedingPermission();

        if (needing.length) {

            folderList.append(h(
                "button",
                {
                    type: "button",
                    class: "continua-button continua-button--wide continua-button--attention",
                    html: icon("reconnect") + "<span>Reconnect music folders</span>",
                    title: "The browser needs your permission again to read: " +
                        needing.map(folder => folder.name).join(", "),
                    onClick: () => Continua.LibraryFolders.reconnect().catch(showError)
                }));
        }

        for (const folder of Continua.Library.getFolders()) {

            if (Continua.LibraryFolders.isWaitingToBeChosen(folder)) {

                folderList.append(h(
                    "div",
                    { class: "continua-folder" },
                    h(
                        "button",
                        {
                            type: "button",
                            class: "continua-button continua-button--wide " +
                                "continua-button--attention",
                            title: "This folder was imported.  Choose it on this computer to " +
                                "play " +
                                "its tracks, which keep their analyses.",
                            onClick: () => Continua.LibraryFolders.addFolder().catch(showError)
                        },
                        "Choose " + folder.name + " again"),
                    removeFolderButton(folder)));
                continue;
            }

            const duplicateCount = Continua.LibraryDuplicates.getCount(folder.id);
            const title = (folder.handle
                ? "Music folder"
                : "Chosen this visit only: this browser can't keep folders") +
                (duplicateCount ? ".  Duplicate tracks left out: " + duplicateCount : "");

            folderList.append(h(
                "div",
                { class: "continua-folder" },
                h("span", { class: "continua-folder__name", title }, folder.name),
                iconButton(
                    "reconnect",
                    "Read " + folder.name + " again for new tracks",
                    () => Continua.LibraryScanning.rescan().catch(showError),
                    "continua-icon-button--small"),
                removeFolderButton(folder)));
        }

        backgroundToggle.checked = Continua.AnalysisQueue.isBackgroundAnalysisEnabled();
    };

    return { folderList, backgroundToggle, renderFolders };
};
