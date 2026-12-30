/**
 * The test case being listened to in the Test cases window: its track, its fresh analysis, once
 * there is one, and which of the two's beats are being heard.  Kept outside the window's contents,
 * as it's also needed when the window closes.
 */
Continua.TestListening = (() => {

    "use strict";

    return { testCase: null, found: null, which: "corrected", isAnalysing: false };
})();
