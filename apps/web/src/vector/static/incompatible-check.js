/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// Shows a static error page when the app's entry module never ran, as then the app cannot show one itself: the browser
// cannot run the app's code, or the code did not load. Plain ES5, so that old browsers can run it.

// oxlint-disable-next-line no-var -- old browsers have no `let` or `const`
var syntaxError = false;
// A browser which cannot parse the app's code reports it here, before the page has loaded
window.addEventListener("error", function (event) {
    if (event.error && event.error.name === "SyntaxError") syntaxError = true;
});

document.addEventListener("DOMContentLoaded", function () {
    // The app's modules have all run by now; see index.ts
    if (window.mxAppCodeRuns) return;

    // Module scripts and import maps load the app's code. A browser with both, which could parse it, should have run
    // it, so the code must have failed to load.
    // oxlint-disable-next-line no-var -- old browsers have no `let` or `const`
    var supported =
        !syntaxError &&
        "noModule" in document.createElement("script") &&
        typeof HTMLScriptElement.supports === "function" &&
        HTMLScriptElement.supports("importmap");

    // Shown as the app shows its static error pages, see index.ts
    document.body.style.removeProperty("height");
    // oxlint-disable-next-line no-var -- old browsers have no `let` or `const`
    var iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "");
    iframe.src = supported ? "static/unable-to-load.html" : "static/incompatible-browser.html";
    iframe.style.cssText =
        "width: 100%; height: 100%; position: absolute; top: 0; left: 0; right: 0; bottom: 0; border: 0";
    document.getElementById("matrixchat").appendChild(iframe);
});
