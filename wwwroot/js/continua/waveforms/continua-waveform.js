/**
 * Draws a track's waveform on a canvas.
 */
Continua.Waveform = (() => {

    "use strict";

    /**
     * Draws a track's waveform, from its analysis, between two times (seconds into it), with the
     * phrases as bands of colour behind it (the mix-in and mix-out tinted).
     *
     * Returns the lines to show over it (see createLineLayer): its beats, downbeats and phrase
     * starts, where there's room, its mix points, and the times marked.
     *
     * @param {object} options - from and to, the times shown; playhead, a time to mark; cursor,
     *   another; lane, { top, height } in the canvas's pixels (the whole of it by default); dim, to
     *   draw it paler; labels, to number the bars; otherMixPoints, to show the other places that it
     *   could be mixed in and out.
     */
    const drawWaveform = (context, width, analysis, options) => {

        const top = options.lane?.top ?? 0;
        const height = options.lane?.height ??
            context.canvas.height / (window.devicePixelRatio || 1);
        const from = options.from;
        const to = options.to;
        const palette = Continua.WaveformPalette.getPalette();
        const scale = width / (to - from);
        const x = (time) => (time - from) * scale;
        const lines = [];
        const flags = [];

        context.save();
        context.beginPath();
        context.rect(0, top, width, height);
        context.clip();

        context.fillStyle = palette.background;
        context.fillRect(0, top, width, height);

        if (!analysis) {

            context.fillStyle = palette.noAnalysis;
            context.font = "12px sans-serif";
            context.fillText("Not analysed yet", 8, top + height / 2 + 4);
            context.restore();

            return { top, height, beatSpacing: 0, lines, flags };
        }

        const beats = analysis.beats || [];
        const phraseStarts = analysis.phraseStarts || [];
        const eightBar = new Set(analysis.eightBarStarts || []);
        const beatAt = (index) => beats[index] ?? (index >= beats.length ? analysis.duration : 0);

        // The phrases, alternately shaded.
        phraseStarts.forEach((index, k) => {

            const start = beatAt(index);
            const stop = k + 1 < phraseStarts.length
                ? beatAt(phraseStarts[k + 1])
                : beatAt(beats.length - 1);

            if (stop < from || start > to) return;

            context.fillStyle = palette.phrases[k % 2];
            context.fillRect(x(start), top, x(stop) - x(start), height);
        });

        // The mix points' spans.
        const tint = (point, colour) => {

            if (!point) return;

            const start = point.time;
            const stop = Continua.Downbeats.getBeatTime(analysis, point.beatIndex + point.beats);

            context.fillStyle = colour;
            context.fillRect(x(start), top, x(stop) - x(start), height);
        };

        tint(analysis.mixIn, palette.mixIn);
        tint(analysis.mixOut, palette.mixOut);

        // The waveform, coloured by how much of it is bass (blue), middle (teal) and treble (pale).
        const overview = analysis.overview;

        if (overview) {

            const waveHeight = Continua.WaveformStyle.getWaveHeight();
            const rate = analysis.overviewRate;
            const columns = overview.length / 4;
            const middle = top + height / 2;
            const step = Math.max(1, Math.floor(rate / scale));

            for (let px = 0; px < width; px++) {

                const column = Math.floor((from + px / scale) * rate);

                if (column < 0 || column >= columns) continue;

                let peak = 0;
                let low = 0;
                let mid = 0;
                let high = 0;
                let count = 0;

                for (let c = column; c < Math.min(columns, column + step); c++) {

                    peak = Math.max(peak, overview[c * 4]);
                    low += overview[c * 4 + 1];
                    mid += overview[c * 4 + 2];
                    high += overview[c * 4 + 3];
                    count++;
                }

                low /= count * 255;
                mid /= count * 255;
                high /= count * 255;

                const amplitude = peak / 255 * height / 2 * waveHeight;
                const [red, green, blue] = palette.wave(low, mid, high)
                    .map(value => Math.round(Math.min(255, value)));

                context.fillStyle = options.dim
                    ? `rgba(${red}, ${green}, ${blue}, 0.45)`
                    : `rgb(${red}, ${green}, ${blue})`;
                context.fillRect(px, middle - amplitude, 1, amplitude * 2 || 1);
            }
        }

        // The beats, downbeats and phrase starts, where they're far enough apart to see.
        const beatSpacing = beats.length > 1
            ? scale * (beats[beats.length - 1] - beats[0]) / (beats.length - 1)
            : 0;
        const downbeats = new Set(Continua.Downbeats.getIndexes(analysis));
        const phraseSet = new Set(phraseStarts);

        // The number of the bar the beat is in.
        let bar = 0;

        for (let index = 0; index < beats.length; index++) {

            const time = beats[index];
            const isDownbeat = downbeats.has(index);

            if (isDownbeat) bar++;

            if (time < from || time > to) continue;

            const isPhrase = phraseSet.has(index);

            if (isPhrase) {

                lines.push({ type: eightBar.has(index) ? "eight-bar" : "phrase", x: x(time) });

                if (options.labels) {

                    context.fillStyle = palette.label;
                    context.font = "10px sans-serif";
                    context.fillText("bar " + bar, x(time) + 3, top + 11);
                }
            }
            else if (isDownbeat && beatSpacing * 4 >= 6) {
                lines.push({ type: "downbeat", x: x(time) });
            }
            else if (beatSpacing >= 6) {
                lines.push({ type: "beat", x: x(time) });
            }
        }

        // The mix points' flags.
        const flag = (point, text, type, isOther) => {

            if (!point || point.time < from || point.time > to) return;

            // As continua.css's for the flags.
            context.font = "bold 10px sans-serif";

            lines.push({ type, isOther, x: x(point.time) });
            flags.push({
                type,
                isOther,
                text,
                x: x(point.time),
                width: context.measureText(text).width + 6
            });
        };

        if (options.otherMixPoints) {

            const flagOthers = (key, text, type) => Continua.Downbeats.getMixPoints(analysis, key)
                .filter(({ isPreferred }) => !isPreferred)
                .forEach(({ point }) => flag(point, text, type, true));

            flagOthers("mixIn", "IN?", "mix-in");
            flagOthers("mixOut", "OUT?", "mix-out");
        }

        flag(analysis.mixIn, "MIX IN", "mix-in");
        flag(analysis.mixOut, "MIX OUT", "mix-out");

        const marker = (time, type) => {

            if (time === null || time === undefined || time < from || time > to) return;

            lines.push({ type, x: x(time) });
        };

        marker(options.cursor, "cursor");
        marker(options.playhead, "playhead");

        context.restore();

        return { top, height, beatSpacing, lines, flags };
    };

    /**
     * Sizes a canvas to its element's size at the screen's pixel density, returning its context
     * scaled to CSS pixels, and its width and height in them.
     */
    const prepareCanvas = (canvas) => {

        const ratio = window.devicePixelRatio || 1;
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;

        if (canvas.width !== Math.round(width * ratio) ||
            canvas.height !== Math.round(height * ratio)) {

            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);
        }

        const context = canvas.getContext("2d");

        context.setTransform(ratio, 0, 0, ratio, 0, 0);

        return { context, width, height };
    };

    return { drawWaveform, prepareCanvas };
})();
