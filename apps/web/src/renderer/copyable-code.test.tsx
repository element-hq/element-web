/*
Copyright 2026 Rick van Hattem

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { fireEvent, render, screen, type RenderResult } from "test-utils-rtl";
import parse from "html-react-parser";
import { copyPlainTextToClipboard } from "@element-hq/element-web-shared-utils";
import { stubClient, withClientContextRenderOptions } from "test-utils";

import {
    codeBlockRenderer,
    combineRenderers,
    copyableCodeRenderer,
    keywordPillRenderer,
    spoilerRenderer,
} from "./index";

vi.mock("@element-hq/element-web-shared-utils", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@element-hq/element-web-shared-utils")>()),
    copyPlainTextToClipboard: vi.fn(),
}));

const copyMock = vi.mocked(copyPlainTextToClipboard);

function renderBody(input: string, keywordRegexpPattern?: RegExp): RenderResult {
    return render(
        <div data-testid="body">
            {parse(input, {
                replace: combineRenderers(
                    copyableCodeRenderer,
                    keywordPillRenderer,
                    spoilerRenderer,
                    codeBlockRenderer,
                )({ isHtml: true, keywordRegexpPattern }),
            })}
        </div>,
        withClientContextRenderOptions(stubClient()),
    );
}

const copyButtonNames = (): (string | null)[] =>
    screen.queryAllByRole("button", { name: /^Copy / }).map((button) => button.getAttribute("aria-label"));

describe("copyableCodeRenderer", () => {
    beforeEach(() => {
        copyMock.mockReset().mockResolvedValue(true);
    });

    it.each([
        ["plain text", "Your verification code is 482913, thanks", ["Copy 482913"]],
        ["an element", "Your verification code is <b>482913</b>, thanks", ["Copy 482913"]],
        [
            "several elements",
            "<p>Use 482913</p><p>See WEB-1234 of 2026</p>",
            ["Copy 482913", "Copy WEB-1234", "Copy 2026"],
        ],
    ])("makes codes in %s copyable", (_name, input, expected) => {
        renderBody(input);
        expect(copyButtonNames()).toEqual(expected);
    });

    it("leaves the text of the message as it was", () => {
        renderBody("Your <b>code</b> is 482 913 for WEB-1234, thanks");
        expect(screen.getByTestId("body").textContent).toBe("Your code is 482 913 for WEB-1234, thanks");
    });

    it.each([
        ["a link", '<a href="https://example.com/2024">https://example.com/ 2024</a>'],
        ["inline code", "<code>482913</code>"],
        ["a code block", "<pre><code>482913</code></pre>"],
        ["a spoiler", "<span data-mx-spoiler>482913</span>"],
    ])("leaves digits in %s alone", (_name, input) => {
        renderBody(`See ${input}`);
        expect(copyButtonNames()).toEqual([]);
    });

    it("still applies the other renderers to the text around the codes", () => {
        const { container } = renderBody("spam 482913, eggs 1234 spam", /(spam|eggs)/i);
        expect(Array.from(container.querySelectorAll(".mx_KeywordPill"), (pill) => pill.textContent)).toEqual([
            "spam",
            "eggs",
            "spam",
        ]);
        expect(copyButtonNames()).toEqual(["Copy 482913", "Copy 1234"]);
    });

    it("has a button for each of 5 codes", () => {
        renderBody("<p>1001, 1002, 1003</p><p>1004, 1005</p>");
        expect(copyButtonNames()).toHaveLength(5);
    });

    it("has no buttons for more than 5 codes, but still copies from a click", () => {
        renderBody("<p>1001, 1002, 1003</p><p>1004, 1005, 1006</p>");
        expect(copyButtonNames()).toEqual([]);
        fireEvent.click(screen.getByText("1006"));
        expect(copyMock).toHaveBeenCalledExactlyOnceWith("1006");
    });

    it("does not count codes it leaves alone", () => {
        renderBody("<code>1001, 1002, 1003, 1004, 1005</code> 482913");
        expect(copyButtonNames()).toEqual(["Copy 482913"]);
    });

    it("copies the digits without separators", async () => {
        renderBody("Your verification code is 482 913");
        fireEvent.click(screen.getByRole("button", { name: "Copy 482 913" }));
        expect(copyMock).toHaveBeenCalledExactlyOnceWith("482913");
        expect(await screen.findByRole("button", { name: "Copied!" })).toBeInTheDocument();
    });
});
