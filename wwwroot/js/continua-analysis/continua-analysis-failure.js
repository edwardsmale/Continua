/**
 * The errors for a track that can't be analysed, such as one with no beat, as against those for
 * something gone wrong.
 */
Continua.AnalysisFailure = (() => {

    "use strict";

    const create = (message) => Object.assign(new Error(message), { isAnalysisFailure: true });

    return { create };
})();
