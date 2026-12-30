/**
 * Dark mode, and the waveforms' colours in light and dark mode.
 */
Continua.WaveformPalette = (() => {

    "use strict";

    // The waveforms' colours, light and dark (as continua.css's, with continua-dark on the body).
    // Their lines' are Continua.WaveformStyle's.
    const PALETTES = {
        light: {
            background: "#f4f5f8",
            noAnalysis: "#9aa1b1",
            phrases: ["#eef1f9", "#e4e9f7"],
            mixIn: "rgba(46, 160, 90, 0.16)",
            mixOut: "rgba(230, 120, 30, 0.18)",
            wave: (low, mid, high) => [40 + 150 * high, 70 + 110 * mid + 40 * high, 150 + 90 * low],
            label: "#1d3fa8"
        },
        dark: {
            background: "#12151d",
            noAnalysis: "#737a8c",
            phrases: ["#171b26", "#1e2333"],
            mixIn: "rgba(70, 200, 120, 0.14)",
            mixOut: "rgba(240, 140, 50, 0.16)",
            wave: (low, mid, high) =>
                [70 + 160 * high, 110 + 110 * mid + 30 * high, 190 + 65 * low],
            label: "#8fa9ff"
        }
    };

    const isDarkMode = () => document.body.classList.contains("continua-dark");

    const getPalette = () => isDarkMode() ? PALETTES.dark : PALETTES.light;

    return { isDarkMode, getPalette };
})();
