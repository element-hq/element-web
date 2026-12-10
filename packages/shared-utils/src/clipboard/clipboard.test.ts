/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";

import { copyPlainTextToClipboard, copyRichTextToClipboard } from "./clipboard";

describe("copyPlainTextToClipboard", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("should copy the text with the clipboard API", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { writeText } });

        await expect(copyPlainTextToClipboard("foo")).resolves.toBe(true);
        expect(writeText).toHaveBeenCalledWith("foo");
    });

    it("should fall back to execCommand when the clipboard API is missing", async () => {
        vi.stubGlobal("navigator", {});
        // happy-dom does not implement execCommand, so provide it for this test
        const execCommand = vi.fn().mockReturnValue(true);
        document.execCommand = execCommand;

        try {
            await expect(copyPlainTextToClipboard("foo")).resolves.toBe(true);
            expect(execCommand).toHaveBeenCalledWith("copy");
            // The temporary textarea is removed
            expect(document.querySelector("textarea")).toBeNull();
        } finally {
            // @ts-expect-error -- remove the method added above
            delete document.execCommand;
        }
    });

    it("should return false when copying fails", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const writeText = vi.fn().mockRejectedValue(new Error("denied"));
        vi.stubGlobal("navigator", { clipboard: { writeText } });

        await expect(copyPlainTextToClipboard("foo")).resolves.toBe(false);
        expect(console.error).toHaveBeenCalled();
    });
});

describe("copyRichTextToClipboard", () => {
    /** Records the data each ClipboardItem was created with, so the tests can read it back. */
    class FakeClipboardItem {
        public constructor(public readonly items: Record<string, Blob>) {}
    }

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("writes html and plain text in one ClipboardItem", async () => {
        const write = vi.fn().mockResolvedValue(undefined);
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { write, writeText } });
        vi.stubGlobal("ClipboardItem", FakeClipboardItem);

        await expect(copyRichTextToClipboard("<b>hi</b>", "**hi**")).resolves.toBe(true);

        expect(write).toHaveBeenCalledTimes(1);
        const [items] = write.mock.calls[0] as [FakeClipboardItem[]];
        expect(items).toHaveLength(1);
        expect(Object.keys(items[0].items)).toEqual(["text/html", "text/plain"]);
        await expect(items[0].items["text/html"].text()).resolves.toBe("<b>hi</b>");
        await expect(items[0].items["text/plain"].text()).resolves.toBe("**hi**");
        expect(writeText).not.toHaveBeenCalled();
    });

    it("falls back to plain text when ClipboardItem is missing", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const write = vi.fn().mockResolvedValue(undefined);
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { write, writeText } });
        vi.stubGlobal("ClipboardItem", undefined);

        await expect(copyRichTextToClipboard("<b>hi</b>", "**hi**")).resolves.toBe(true);
        expect(write).not.toHaveBeenCalled();
        expect(writeText).toHaveBeenCalledWith("**hi**");
    });

    it("falls back to plain text when clipboard.write is missing", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { writeText } });
        vi.stubGlobal("ClipboardItem", FakeClipboardItem);

        await expect(copyRichTextToClipboard("<b>hi</b>", "**hi**")).resolves.toBe(true);
        expect(writeText).toHaveBeenCalledWith("**hi**");
    });

    it("falls back to plain text when clipboard.write rejects", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const write = vi.fn().mockRejectedValue(new Error("NotAllowedError"));
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { write, writeText } });
        vi.stubGlobal("ClipboardItem", FakeClipboardItem);

        await expect(copyRichTextToClipboard("<b>hi</b>", "**hi**")).resolves.toBe(true);
        expect(writeText).toHaveBeenCalledWith("**hi**");
        expect(console.warn).toHaveBeenCalled();
    });
});
