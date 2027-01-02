/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { formatLogArg } from "./logFormat";

describe("formatLogArg", () => {
    it("formats a DOMException with its name and code", () => {
        expect(formatLogArg(new DOMException("Data lost", "NotReadableError"))).toBe(
            "Data lost (NotReadableError | 0)",
        );
    });

    it("formats an error with its message and stack", () => {
        const error = new Error("Something broke");
        expect(formatLogArg(error)).toBe(`Something broke\n${error.stack}`);
    });

    it("formats an object as JSON, even if it refers to itself", () => {
        const obj: Record<string, unknown> = { count: 2 };
        obj.self = obj;
        expect(formatLogArg(obj)).toBe('{"count":2,"self":"<$ cycle-trimmed $>"}');
    });

    describe("events", () => {
        /** Dispatches an event on a stand-in for the object it happened to, which sets its target. */
        function dispatchOn<T extends object>(target: T, event: Event): Event {
            Object.assign(new EventTarget(), target).dispatchEvent(event);
            return event;
        }

        it("describes an event which has no detail, such as a failed image load", () => {
            const event = dispatchOn({ tagName: "IMG" }, new Event("error"));
            expect(formatLogArg(event)).toBe('[Event "error" on <img>]');
        });

        it("includes the error of the target, such as a file which could not be read", () => {
            class FileReader extends EventTarget {
                public error = new DOMException("Data lost", "NotReadableError");
            }
            const event = new Event("error");
            new FileReader().dispatchEvent(event);
            expect(formatLogArg(event)).toBe('[Event "error" on FileReader: Data lost (NotReadableError | 0)]');
        });

        it("includes the error of a media element, which is not an Error", () => {
            class MediaError {
                public code = 4;
                public message = "Format not supported";
            }
            const event = dispatchOn({ tagName: "VIDEO", error: new MediaError() }, new Event("error"));
            expect(formatLogArg(event)).toBe('[Event "error" on <video>: MediaError 4 (Format not supported)]');
        });

        it("includes the error and location of an uncaught error", () => {
            const error = new Error("Something broke");
            const event = Object.assign(new Event("error"), {
                message: "Uncaught Error: Something broke",
                filename: "https://example.com/app.js",
                lineno: 12,
                colno: 34,
                error,
            });
            expect(formatLogArg(event)).toBe(
                `[Event "error": Something broke\n${error.stack} at https://example.com/app.js:12:34]`,
            );
        });

        it("falls back to the message of an uncaught error which has no error object", () => {
            const event = Object.assign(new Event("error"), { message: "Script error.", error: null });
            expect(formatLogArg(event)).toBe('[Event "error": Script error.]');
        });

        it("includes the reason for an unhandled rejection", () => {
            const event = Object.assign(new Event("unhandledrejection"), {
                reason: new DOMException("Aborted", "AbortError"),
            });
            expect(formatLogArg(event)).toBe('[Event "unhandledrejection": Aborted (AbortError | 20)]');
        });

        it("describes an event which was never dispatched", () => {
            expect(formatLogArg(new Event("load"))).toBe('[Event "load"]');
        });
    });

    it("leaves other values as they are", () => {
        expect(formatLogArg("text")).toBe("text");
        expect(formatLogArg(3)).toBe(3);
    });
});
