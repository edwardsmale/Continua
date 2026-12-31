/**
 * The queue: what's playing next, each with the transition into it, a beat-matched mix where the
 * tracks allow, otherwise an echo, a brake or a fade.
 */
Continua.QueuePanel = () => {

    "use strict";

    const { h, icon, iconButton, showError } = Continua.Elements;
    const { formatBpm, transitionDescription, transitionName, TRANSITION_NAMES } =
        Continua.Formatting;

    const element = h("section", { class: "continua-queue", "aria-label": "Queue" });
    const list = h("ol", { class: "continua-queue__list" });

    element.append(
        h(
            "div",
            { class: "continua-queue__top" },
            h("h2", { class: "continua-queue__heading" }, "Up next"),
            iconButton("shuffle", "Shuffle the queue", () => Continua.Player.shuffleQueue()),
            iconButton("save", "Save the queue as a playlist", () => {

                const state = Continua.Player.getState();
                const ids = [state.current?.trackId].concat(state.queue).filter(Boolean);

                if (!ids.length) return;

                Ren.CreateTextEditorPopupWindow(
                    "Save as playlist",
                    "Playlist " + (Continua.Playlists.getAll().length + 1),
                    (name) => {

                        name = name.replace(/\s+/g, " ").trim();

                        if (name) {
                            Continua.Playlists.create(name, ids).then(() => Ren.PopupSuccessMessage(
                                "Saved as " + Ren.HtmlUtils.escapeHtml(name)));
                        }
                    });
            }),
            iconButton("clear", "Clear the queue", () => Continua.Player.clearQueue())),
        list);

    // The analyses of the queued tracks, loaded for the transitions between them.
    const loadAnalyses = async (trackIds) => {

        let loaded = false;

        for (const trackId of trackIds) {

            if (!Continua.Analyser.getCachedAnalysis(trackId) &&
                await Continua.Analyser.getAnalysis(trackId)) {

                loaded = true;
            }
        }

        if (loaded) render();
    };

    const transitionInto = (fromId, toId, index, state) => {

        if (index === 0 && state.plan && state.plan.trackId === toId &&
            state.plan.type !== "preparing") {

            return {
                type: state.plan.type,
                text: transitionName(state.plan),
                title: transitionDescription(state.plan)
            };
        }

        const from = fromId && Continua.Analyser.getCachedAnalysis(fromId);
        const to = Continua.Analyser.getCachedAnalysis(toId);

        if (!from || !to) {

            const isTooLong = [!from && fromId, !to && toId].some(trackId =>
                trackId &&
                Continua.LibraryLongTracks.isTooLong(Continua.Library.getTrack(trackId)));

            return {
                type: "unknown",
                text: isTooLong ? "Not beat-matched (too long to analyse)" : "Not analysed yet"
            };
        }

        if (state.autoMix && !state.isQueueHeld && Continua.Player.canBeatmix(from, to)) {
            return { type: "beatmix", text: TRANSITION_NAMES.beatmix };
        }

        return {
            type: "fallback",
            text: from.beats?.length ? "Echo or brake (can't be beat-matched)" : "Fade"
        };
    };

    let dragIndex = null;

    // ---- Tracks dragged from the library ----

    // One dropped on a queued track goes before it; on what's playing, next; and anywhere else, at
    // the end.
    const TRACK_TYPE = "text/x-continua-track";

    const showDropPlace = (target) => {

        const item = target?.closest(".continua-queue__item[data-index]") ?? null;

        element.classList.toggle("continua-queue--drop", !!target && !item);
        list.querySelectorAll(".continua-queue__item--drop")
            .forEach(other => other.classList.toggle("continua-queue__item--drop", other === item));
        item?.classList.add("continua-queue__item--drop");
    };

    element.addEventListener("dragover", (event) => {

        if (!event.dataTransfer.types.includes(TRACK_TYPE)) return;

        event.preventDefault();
        showDropPlace(event.target);
    });

    element.addEventListener("dragleave", (event) => {

        if (event.dataTransfer.types.includes(TRACK_TYPE) &&
            !element.contains(event.relatedTarget)) {

            showDropPlace(null);
        }
    });

    element.addEventListener("drop", (event) => {

        const trackId = event.dataTransfer.getData(TRACK_TYPE);

        if (!trackId) return;

        event.preventDefault();
        showDropPlace(null);

        const item = event.target.closest(".continua-queue__item");
        const index = !item
            ? Continua.Player.getState().queue.length
            : Number(item.dataset.index ?? 0);

        Continua.Player.insertInQueue(trackId, index);
    });

    const render = () => {

        const state = Continua.Player.getState();

        list.innerHTML = "";

        const playing = [state.current, state.incoming].filter(Boolean);

        for (const deck of playing) {

            const track = Continua.Library.getTrack(deck.trackId);
            const mix = deck === state.incoming ? state.plan : null;

            list.append(h(
                "li",
                { class: "continua-queue__item continua-queue__item--playing" },
                h(
                    "div",
                    {
                        class: "continua-queue__label",
                        title: transitionDescription(mix)
                    },
                    deck !== state.incoming
                        ? "Playing"
                        : "Mixing in" + (mix ? " · " + transitionName(mix) : "")),
                h("div", { class: "continua-queue__title" }, track?.title || ""),
                h("div", { class: "continua-queue__artist" }, track?.artist || "")));
        }

        if (!state.queue.length) {
            list.append(h(
                "li",
                { class: "continua-queue__none" },
                "Nothing queued.  Drag tracks here, or use their buttons to play them next or " +
                "add them to the end."));
        }

        let previousId = state.incoming?.trackId || state.current?.trackId || null;

        state.queue.forEach((trackId, index) => {

            const track = Continua.Library.getTrack(trackId);
            const transition = transitionInto(previousId, trackId, index, state);

            previousId = trackId;

            const item = h(
                "li",
                {
                    class: "continua-queue__item",
                    "data-index": index,
                    draggable: "true",
                    onDragstart: (event) => {

                        dragIndex = index;
                        event.dataTransfer.effectAllowed = "move";
                    },
                    onDragover: (event) => {

                        if (dragIndex === null) return;

                        event.preventDefault();
                        item.classList.add("continua-queue__item--drop");
                    },
                    onDragleave: () => item.classList.remove("continua-queue__item--drop"),
                    onDrop: (event) => {

                        event.preventDefault();

                        if (dragIndex !== null && dragIndex !== index) {
                            Continua.Player.moveInQueue(dragIndex, index);
                        }

                        dragIndex = null;
                    },
                    onDragend: () => { dragIndex = null; }
                },
                h(
                    "div",
                    {
                        class: "continua-queue__transition continua-queue__transition--" +
                            transition.type,
                        title: transition.title || "",
                        html: icon("rings") + "<span>" + Ren.HtmlUtils.escapeHtml(transition.text) +
                            "</span>"
                    }),
                h(
                    "div",
                    { class: "continua-queue__title" },
                    track?.title || "(not in the library)"),
                h(
                    "div",
                    { class: "continua-queue__artist" },
                    [
                        track?.artist, track?.bpm ? formatBpm(track.bpm, 1) + " BPM" : ""
                    ].filter(Boolean).join(" · ")),
                h(
                    "div",
                    { class: "continua-queue__buttons" },
                    iconButton(
                        "play",
                        "Play now",
                        () => {

                            Continua.Player.removeFromQueue(index);
                            Continua.Player.playNow(trackId);
                        },
                        "continua-icon-button--small"),
                    iconButton(
                        "mixNow",
                        "Mix in now",
                        () => Continua.Player.mixNow(trackId).catch(showError),
                        "continua-icon-button--small"),
                    iconButton(
                        "up",
                        "Move up",
                        () => Continua.Player.moveInQueue(index, Math.max(0, index - 1)),
                        "continua-icon-button--small"),
                    iconButton(
                        "down",
                        "Move down",
                        () => Continua.Player.moveInQueue(
                            index,
                            Math.min(state.queue.length - 1, index + 1)),
                        "continua-icon-button--small"),
                    iconButton(
                        "remove",
                        "Take out of the queue",
                        () => Continua.Player.removeFromQueue(index),
                        "continua-icon-button--small")));

            Ren.AddContextMenuItems(item, () => [
                {
                    text: "Move to the top",
                    id: "continua-queue-top",
                    action: () => Continua.Player.moveInQueue(index, 0)
                },
                {
                    text: "Move to the bottom",
                    id: "continua-queue-bottom",
                    action: () => Continua.Player.moveInQueue(index, state.queue.length - 1)
                },
                {
                    text: "Analysis...",
                    id: "continua-queue-analysis",
                    action: () => Continua.Requests.continuaAnalysisWindow.notify(trackId)
                }
            ]);

            list.append(item);
        });

        loadAnalyses([state.current?.trackId, state.incoming?.trackId]
            .concat(state.queue)
            .filter(Boolean));
    };

    Continua.Events.continuaQueueChanged.handle(render);
    Continua.Events.continuaPlayerChanged.handle(render);
    Continua.Events.continuaTrackAnalysed.handle(render);
    Continua.Events.continuaLibraryChanged.handle(render);

    render();

    return { element };
};

Continua.Visualisations.register("ContinuaQueue", "ren-continua-queue", Continua.QueuePanel);
