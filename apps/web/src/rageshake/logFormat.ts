/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// Kept apart from rageshake.ts so that workers can format their logs without loading the log store.

import { getCircularReplacer } from "../utils/JSON";

/** The console functions which are logged, and the level each is logged at. */
export const consoleFunctionsToLevels = {
    log: "I",
    info: "I",
    warn: "W",
    error: "E",
    debug: "D",
} as const;

/** The name of a console function which is logged. */
export type LogFunctionName = keyof typeof consoleFunctionsToLevels;

/**
 * The deepest `Error.cause` to include in a log line. Stops a chain which refers back to itself from
 * looping forever.
 */
const MAX_ERROR_CAUSE_DEPTH = 5;

/**
 * Convert a value passed to a console function into the text written to the log.
 *
 * Errors include their `cause`, as that often holds the underlying error (for example the
 * `DOMException` from a failed IndexedDB request) which explains the error being logged.
 *
 * @param arg - the value passed to the console function.
 * @param depth - how many causes deep this value is.
 * @returns the text to write to the log.
 */
export function formatLogArg(arg: unknown, depth = 0): string {
    let text: string;
    if (arg instanceof DOMException) {
        text = arg.message + ` (${arg.name} | ${arg.code})`;
    } else if (arg instanceof Error) {
        text = arg.message + (arg.stack ? `\n${arg.stack}` : "");
    } else if (typeof arg === "object") {
        return JSON.stringify(arg, getCircularReplacer());
    } else {
        // Left as-is so that joining the line handles it as it always has.
        return arg as string;
    }

    if (arg.cause !== undefined) {
        if (depth >= MAX_ERROR_CAUSE_DEPTH) {
            text += `\nMaximum error cause depth exceeded!`;
        } else {
            text += `\nCaused by: ${formatLogArg(arg.cause, depth + 1)}`;
        }
    }
    return text;
}
