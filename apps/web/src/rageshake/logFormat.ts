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
 * Describe a DOM event, such as the one an `onerror` handler is given.
 *
 * Everything an event holds lives on its prototype, so as JSON it is only `{"isTrusted":true}`. This
 * names the event and what it happened to, and includes the error if the event or its target has one.
 *
 * @param event - the event to describe.
 * @returns the text to write to the log.
 */
function formatEvent(event: Event): string {
    let text = `${event.constructor.name} "${event.type}"`;

    // Read loosely, as which of these exist depends on the kind of event and of target
    const target = event.target as { tagName?: string; constructor: { name: string }; error?: unknown } | null;
    if (target) {
        text += ` on ${target.tagName ? `<${target.tagName.toLowerCase()}>` : target.constructor.name}`;
    }

    const { message, filename, lineno, colno, error, reason } = event as Partial<ErrorEvent & PromiseRejectionEvent>;
    // An uncaught error or rejection carries its error. A failed request, file read or media element holds it
    // on the target instead. A failed image load has no detail to give at all.
    const detail = error ?? reason ?? target?.error;
    if (detail instanceof Error || detail instanceof DOMException) {
        text += `: ${formatLogArg(detail)}`;
    } else if (detail && typeof detail === "object" && "code" in detail) {
        // A MediaError, which is not an Error
        const { code, message: mediaMessage } = detail as MediaError;
        text += `: ${detail.constructor.name} ${code}${mediaMessage ? ` (${mediaMessage})` : ""}`;
    } else if (message) {
        text += `: ${message}`;
    }
    if (filename) text += ` at ${filename}:${lineno}:${colno}`;

    return `[${text}]`;
}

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
    } else if (arg instanceof Event) {
        return formatEvent(arg);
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
