/**
 * PosBpm: a run of beats, from a start position, of a beat length.
 */
Continua.AnalysisPosBpm = (() => {

    "use strict";

    const { MIX_BEATS } = Continua.AnalysisConstants;
    const Numbers = Continua.AnalysisNumbers;

    /**
     * Creates a PosBpm, MIX_BEATS beats long if it isn't given a stop position.
     */
    const create = (beatLength, startPos, stopPos) => ({
        beatLength,
        startPos,
        stopPos: stopPos === undefined ? startPos + beatLength * MIX_BEATS : stopPos
    });

    const getBpm = (posBpm) => Numbers.getBpm(posBpm.beatLength);

    const getLengthInBeats = (posBpm) =>
        Numbers.toInt((posBpm.stopPos - posBpm.startPos) / posBpm.beatLength);

    const getMidPos = (posBpm) => posBpm.startPos * 0.5 + posBpm.stopPos * 0.5;

    const getBeat = (posBpm, index) => posBpm.startPos + index * posBpm.beatLength;

    /**
     * Gets a PosBpm that starts later, by the offset, MIX_BEATS beats long.
     */
    const moveBy = (posBpm, offset) => create(posBpm.beatLength, posBpm.startPos + offset);

    return {
        create,
        getBpm,
        getLengthInBeats,
        getMidPos,
        getBeat,
        moveBy
    };
})();
