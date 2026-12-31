/**
 * The columns of the grid of test cases.
 */
Continua.TestCasesWindowColumns = (view) => {

    "use strict";

    const { h, iconButton, showError } = Continua.Elements;
    const { formatBpm, formatTime, trackLabel } = Continua.Formatting;

    const percent = (fraction) => fraction === undefined || fraction === null
        ? ""
        : Math.round(fraction * 100) + "%";

    // The tick box marking a test case as verified.
    const verifiedBox = (testCase, text) => h(
        "label",
        {
            class: "continua-tests__choice",
            title: testCase.verifiedOn ?
                "Verified on " + new Date(testCase.verifiedOn).toLocaleString() :
                "Tick once you've listened to the whole track with its corrected beats, and " +
                "they're " +
                "right"
        },
        h(
            "input",
            {
                type: "checkbox",
                "aria-label": "Verified",
                checked: !!testCase.verifiedOn,
                onChange: (event) =>
                    Continua.TestCases.setVerified(testCase.trackId, event.target.checked)
                        .catch(showError)
            }),
        text);

    // The columns of the grid of test cases.  Each has its value, which the grid sorts, filters and
    // exports by, and show, which draws its cell (see Ren.Extensions.registerCellRenderer) from the
    // test case and how its test stands, so that it can be redrawn while the tests run without
    // redrawing the grid.
    const percentageColumn = (name, heading, tooltip) => ({
        name,
        heading,
        tooltip,
        format: "percentage",
        minWidth: 80,
        getValue: ({ result }) => result?.[name] ?? null,
        show: ({ result }) => percent(result?.[name])
    });

    // A mix point's result: with its time if it's not the expected one, valid or not.
    const mixPointColumn = (name, heading) => {

        const getText = ({ entry, result }) => {

            if (!result) return "";

            return (result[name] ? "✓" : "✗") +
                (result[name] === "same" ? "" : " " + describeMixPoint(entry.found?.[name]));
        };

        return {
            name,
            heading,
            type: "string",
            minWidth: 80,
            getValue: getText,
            show: (test) => {

                if (!test.result) return "";

                const verdict = {
                    same: "As expected",
                    valid: "Not the one expected, but a valid place to mix: on one of the test " +
                        "case's phrase starts, in the right part of the track"
                }[test.result[name]] || "Not the one expected, nor another valid place to mix";

                return h(
                    "span",
                    {
                        title: verdict + ".  Expected: " +
                            describeMixPoint(test.testCase.expected[name]) + ", found: " +
                            describeMixPoint(test.entry.found?.[name])
                    },
                    getText(test));
            }
        };
    };

    const describeMixPoint = (point) => point ? formatTime(point.time) : "none";

    const showButtons = ({ testCase, isPending }) => {

        const testButton = iconButton(
            "tests",
            "Test this track",
            () => Continua.TestRunner.run([testCase.trackId]).catch(showError),
            "continua-icon-button--small");

        testButton.disabled = isPending;

        return h(
            "span",
            { class: "continua-tests__buttons" },
            testButton,
            iconButton(
                "play",
                "Listen: the track with its corrected beats, or those the analysis finds",
                () => view.listening.listen(testCase).catch(showError),
                "continua-icon-button--small"),
            iconButton(
                "analysis",
                "Analysis",
                () => Continua.Requests.continuaAnalysisWindow.notify(testCase.trackId),
                "continua-icon-button--small"),
            iconButton(
                "remove",
                "Remove this test case",
                () => {

                    Ren.PopupConfirm(
                        "Remove the test case for " + trackLabel(testCase) + "?",
                        "Remove test case",
                        () => Continua.TestCases.remove(testCase.trackId));
                },
                "continua-icon-button--small"));
    };

    const getOutcome = ({ entry, result }) => !entry
        ? ""
        : entry.isRunning
        ? "Running…"
        : entry.isWaiting
        ? "Waiting…"
        : entry.error || (result.passed ? "Passed" : "Failed");

    const COLUMNS = [
        {
            name: "trackId",
            heading: "Track ID",
            type: "string",
            isHidden: true,
            getValue: ({ testCase }) => testCase.trackId
        },
        // Shown by a renderer as its text, as Ren would show any HTML in a title as HTML.
        {
            name: "track",
            heading: "Track",
            type: "string",
            getValue: ({ testCase }) => trackLabel(testCase),
            show: ({ testCase }) => trackLabel(testCase)
        },
        {
            name: "verified",
            heading: "Verified",
            type: "string",
            minWidth: 75,
            getValue: ({ testCase }) => testCase.verifiedOn ? "Yes" : "No",
            show: ({ testCase }) => verifiedBox(testCase)
        },
        {
            name: "expectedBpm",
            heading: "BPM",
            tooltip: "The BPM expected",
            type: "number",
            minWidth: 75,
            getValue: ({ testCase }) => testCase.expected.bpm || null,
            show: ({ testCase }) => formatBpm(testCase.expected.bpm, 3)
        },
        {
            name: "bpmError",
            heading: "BPM error",
            tooltip: "How far the BPM found is from the one expected",
            type: "number",
            minWidth: 85,
            getValue: ({ result }) => result?.bpmError ?? null,
            show: ({ result }) => {

                const error = result?.bpmError ?? null;

                return error === null ? "" : (error >= 0 ? "+" : "") + error.toFixed(4);
            }
        },
        percentageColumn("beatsFound", "Beats", "How many of the expected beats were found"),
        percentageColumn("extraBeats", "Extra", "Beats found that weren't expected"),
        percentageColumn("downbeats", "Downbeats", "How many of the expected downbeats were found"),
        {
            ...percentageColumn(
                "phrases",
                "Phrases",
                "How many of the expected phrase starts were found, and whether the rest come " +
                    "back into step with them (✓) or not (✗)"),
            show: ({ result }) => result
                ? percent(result.phrases) + (result.arePhrasesInStep ? " ✓" : " ✗")
                : ""
        },
        mixPointColumn("mixIn", "Mix-in"),
        mixPointColumn("mixOut", "Mix-out"),
        {
            name: "outcome",
            heading: "Result",
            type: "string",
            minWidth: 90,
            getValue: getOutcome,
            show: (test) => h(
                "span",
                {
                    class: test.result
                        ? (test.result.passed ? "continua-tests__passed" : "continua-tests__failed")
                        : null,
                    title: test.entry?.error
                },
                getOutcome(test))
        },
        {
            name: "actions",
            heading: "Actions",
            type: "string",
            minWidth: 125,
            getValue: () => "",
            show: showButtons
        }
    ];

    return { verifiedBox, COLUMNS };
};
