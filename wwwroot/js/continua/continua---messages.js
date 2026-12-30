/**
 * Continua.Events and Continua.Requests, its messages on Ren's message bus.
 *
 * The parts of the page tell each other what's happened with events, and ask for windows with
 * requests, so that they needn't know of each other.  What needs an answer, or to be done in order,
 * is called directly.
 */
Continua.Messages = (() => {

    "use strict";

    // The tracks or folders have changed; the music folders have been read; a track has been
    // analysed (or its analysis corrected); the background analysis has moved on, as its status
    // says; the queue has changed; the playlists have changed; the player has started, stopped,
    // paused or begun a mix; the test cases have changed; a test case has been run, or is waiting
    // to be; the waveforms are to be drawn taller or shorter; dark mode has been turned on or off;
    // the mixer's controls have moved (see Continua.PlayerMixer's getControls).
    const EVENTS = {
        continuaLibraryChanged: Ren.MessageBus.createMessageType([]),
        continuaFoldersRead: Ren.MessageBus.createMessageType([]),
        continuaTrackAnalysed: Ren.MessageBus.createMessageType(["trackId"]),
        continuaAnalysisProgress: Ren.MessageBus.createMessageType(["status"]),
        continuaQueueChanged: Ren.MessageBus.createMessageType([]),
        continuaPlaylistsChanged: Ren.MessageBus.createMessageType([]),
        continuaPlayerChanged: Ren.MessageBus.createMessageType([]),
        continuaTestCasesChanged: Ren.MessageBus.createMessageType([]),
        continuaTestResultsChanged: Ren.MessageBus.createMessageType([]),
        continuaWaveformHeightChanged: Ren.MessageBus.createMessageType([]),
        continuaDarkModeChanged: Ren.MessageBus.createMessageType([]),
        // Only the last is of use, if there are several waiting.
        continuaMixerChanged: Ren.MessageBus.createMessageType(
            ["controls"],
            { dedupeKey: () => "mixer" })
    };

    // The Analysis window, for a track; the Test cases window; to hide or show the mixer; to move
    // one of the mixer's controls ("crossfader", "level", "highPass" or "limiter"), on a side (0
    // for the left, 1 for the right, or null if it's on neither), to a value, or null to put it
    // back.
    const REQUESTS = {
        continuaAnalysisWindow: Ren.MessageBus.createMessageType(["trackId"]),
        continuaTestCasesWindow: Ren.MessageBus.createMessageType([]),
        continuaToggleMixer: Ren.MessageBus.createMessageType([]),
        continuaMoveMixerControl: Ren.MessageBus.createMessageType(
            ["control", "side", "value"],
            { dedupeKey: (control, side) => control + side })
    };

    Object.assign(Ren.Messages.Events, EVENTS);
    Object.assign(Ren.Messages.Requests, REQUESTS);
    Ren.MessageBus.populateMessageNames(EVENTS);
    Ren.MessageBus.populateMessageNames(REQUESTS);

    return { Events: Ren.Messages.Events, Requests: Ren.Messages.Requests };
})();

Continua.Events = Continua.Messages.Events;
Continua.Requests = Continua.Messages.Requests;
