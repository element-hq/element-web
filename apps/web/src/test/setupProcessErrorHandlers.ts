/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
 * Stops anything loaded during a test from installing its own process-wide `uncaughtException` or
 * `unhandledRejection` handler, and fails the test which loaded it.
 *
 * Vitest reports an uncaught error against the test that was running, but only when its own handler is the
 * only one: if there is another, it assumes the error is handled and stays out of the way. Emscripten builds
 * (such as opus-recorder's workers) install handlers which rethrow when they find themselves running under
 * Node, so an error then kills the whole worker. The test file's results are lost, and CI reports nothing
 * more than an exit code.
 *
 * Handlers are refused rather than removed afterwards, so that Vitest keeps reporting errors properly for the
 * rest of the file. Vitest's own handler is registered before this file runs, so it is unaffected.
 *
 * If a dependency does this, keep its code from running under test: the opus-recorder workers, for example,
 * are turned into URLs by a plugin in vitest.config.ts, as webpack does in the real build.
 */

import { afterAll, afterEach } from "vitest";

const WATCHED_EVENTS = new Set<string | symbol>(["uncaughtException", "unhandledRejection"]);
const REGISTRATION_METHODS = ["on", "addListener", "prependListener", "once", "prependOnceListener"] as const;

/** Descriptions of the handlers refused since the last check. */
let refused: string[] = [];

/** Describes what made the current call: the dependency's file if there is one, else the first frames. */
function describeCaller(): string {
    // The first lines are the error message, this function and the wrapper which called it
    const frames = (new Error().stack ?? "").split("\n").slice(3);
    for (const frame of frames) {
        const match = /node_modules\/(?!\.pnpm\/)((?:@[^/]+\/)?[^/]+\/[^:)]+)/.exec(frame);
        if (match) return match[1];
    }
    return frames
        .slice(0, 3)
        .map((f) => f.trim())
        .join(" < ");
}

for (const method of REGISTRATION_METHODS) {
    const original = process[method];
    process[method] = function (this: NodeJS.Process, event: string | symbol, ...rest: unknown[]) {
        if (WATCHED_EVENTS.has(event)) {
            refused.push(`process.${method}("${String(event)}") from ${describeCaller()}`);
            return this;
        }
        return (original as (...args: unknown[]) => NodeJS.Process).call(this, event, ...rest);
    } as (typeof process)[typeof method];
}

function check(): void {
    if (refused.length === 0) return;
    const details = [...new Set(refused)].map((r) => `  ${r}`).join("\n");
    refused = [];
    throw new Error(
        "Something loaded by this test file tried to install a process-wide error handler (if it happened on " +
            "import, the first test is blamed). Vitest stops reporting " +
            "uncaught errors when another handler exists, so a later error would crash the test worker without " +
            "saying which test failed. The handler was not installed. Stop the code below from running under " +
            `test, for example with a plugin in vitest.config.ts or vi.mock():\n${details}`,
    );
}

afterEach(check);
// Covers handlers installed while the test file was being imported, if it has no tests to fail
afterAll(check);
