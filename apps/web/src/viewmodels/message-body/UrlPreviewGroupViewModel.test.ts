/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import { MsgType, type MatrixClient } from "matrix-js-sdk/src/matrix";
import { vi, describe, it, expect, afterEach, type Mock, type MockedObject } from "vitest";

import { MAX_PREVIEWS_WHEN_LIMITED, UrlPreviewGroupViewModel, type UrlPreviewKind } from "./UrlPreviewGroupViewModel";
import type { UrlPreview } from "shared-types";
import { getMockClientWithEventEmitter, mkEvent } from "test-utils";
import { UrlPreviewFetcher } from "../../utils/UrlPreviewFetcher";
import { BUNDLED_URL_PREVIEWS, UNSTABLE_BUNDLED_URL_PREVIEWS } from "../../utils/bundledUrlPreviews";
import { UrlPreviewApi } from "../../modules/UrlPreviewApi";

const IMAGE_MXC = "mxc://example.org/abc";
const BASIC_PREVIEW_OGDATA = {
    "og:title": "This is an example!",
    "og:description": "This is a description",
    "og:type": "document",
    "og:url": "https://example.org",
    "og:site_name": "Example.org",
};

const BUNDLE_PREVIEW_ONE = {
    "matrix:matched_url": "https://example.org/1",
    "og:title": "Bundled one",
    "og:description": "First bundled preview",
    "og:url": "https://example.org/1",
};
const BUNDLE_PREVIEW_TWO = {
    "matrix:matched_url": "https://example.org/2",
    "og:title": "Bundled two",
    "og:description": "Second bundled preview",
    "og:url": "https://example.org/2",
};
const BUNDLE_PREVIEW_THREE = {
    "matrix:matched_url": "https://example.org/3",
    "og:title": "Bundled three",
    "og:description": "Third bundled preview",
    "og:url": "https://example.org/3",
};
const BUNDLE_PREVIEW_WITH_IMAGE = {
    "matrix:matched_url": "https://example.org/image",
    "og:title": "Bundled with image",
    "og:image": IMAGE_MXC,
    "og:image:type": "image/png",
    "og:image:width": 128,
    "og:image:height": 128,
};

function getViewModel({
    mediaVisible = true,
    visible = true,
    showPreview = true,
    urlPreviewKind = "fetchonly",
    content,
}: {
    mediaVisible?: boolean;
    visible?: boolean;
    showPreview?: boolean;
    urlPreviewKind?: UrlPreviewKind;
    content?: object;
} = {}): {
    vm: UrlPreviewGroupViewModel;
    client: MockedObject<MatrixClient>;
    onImageClicked: Mock<(preview: UrlPreview) => void>;
} {
    const client = getMockClientWithEventEmitter({
        baseUrl: "https://server",
        getUrlPreview: vi.fn(),
        mxcUrlToHttp: vi.fn(),
    });
    const onImageClicked = vi.fn<(preview: UrlPreview) => void>();
    const vm = new UrlPreviewGroupViewModel({
        client,
        mediaVisible,
        visible,
        onImageClicked,
        showTooltips: false,
        mxEvent: mkEvent({
            event: true,
            user: "@foo:bar",
            type: "m.room.message",
            content: {
                ...(showPreview ? undefined : { [BUNDLED_URL_PREVIEWS]: [] }),
                ...content,
            },
            id: "$id",
        }),
        urlPreviewKind,
        moduleUrlPreviewApi: new UrlPreviewApi(),
    });
    return { vm, client, onImageClicked };
}

describe("UrlPreviewGroupViewModel", () => {
    // Closed previews are remembered per event in local storage, and every test uses the same event ID.
    afterEach(() => {
        localStorage.clear();
    });

    it("should return no previews by default", () => {
        expect(getViewModel().vm.getSnapshot()).toMatchSnapshot();
    });
    it("should not notify subscribers while there is still nothing to preview", async () => {
        const { vm } = getViewModel();
        const listener = vi.fn();
        vm.subscribe(listener);
        // What a message without links does as it mounts
        await vm.updateEventElement(document.createElement("div"));
        await vm.updateUrlPreviewVisible(true);
        await vm.updateMediaVisible(true);
        expect(listener).not.toHaveBeenCalled();
    });
    it("should not notify subscribers again for a message that opted out of previews", async () => {
        const { vm } = getViewModel({ showPreview: false });
        await vm.updateUrlPreviewVisible(true);
        const listener = vi.fn();
        vm.subscribe(listener);
        await vm.updateMediaVisible(true);
        expect(listener).not.toHaveBeenCalled();
    });
    it("should preview a single valid URL", async () => {
        const { vm, client } = getViewModel();
        client.getUrlPreview.mockResolvedValueOnce(BASIC_PREVIEW_OGDATA);
        const msg = document.createElement("div");
        msg.innerHTML = '<a href="https://example.org">Test</a>';
        await vm.updateEventElement(msg);
        expect(vm.getSnapshot()).toMatchSnapshot();
    });
    it("should preview nested URLs but ignore some element types", async () => {
        const { vm, client } = getViewModel();
        await vm.onTogglePreviewLimit();
        client.getUrlPreview.mockResolvedValue(BASIC_PREVIEW_OGDATA);
        const msg = document.createElement("div");
        msg.innerHTML = `
    <ul>
        <a href="https://example.org/1">Test1</a>
        <li><a href="https://example.org/2">Test2</a></li>
        <li>
            <ol>
                <li><a href="https://example.org/3">Test3</a></li>
            </ol>
        </li>
    </ul>
    <pre><a href="https://example.org">Test4</a></pre>
    <code><a href="https://example.org">Test5</a></code>
    <blockquote><a href="https://example.org">Test6</a></blockquote>`;
        await vm.updateEventElement(msg);
        const { previews } = vm.getSnapshot();
        expect(previews).toHaveLength(3);
        expect(previews).toMatchObject([
            { link: "https://example.org/1" },
            { link: "https://example.org/2" },
            { link: "https://example.org/3" },
        ]);
    });
    it("should hide preview when invisible", async () => {
        const { vm, client } = getViewModel({
            visible: false,
            mediaVisible: true,
            showPreview: true,
            urlPreviewKind: "fetchonly",
        });
        const msg = document.createElement("div");
        msg.innerHTML = '<a href="https://example.org">Test</a>';
        await vm.updateEventElement(msg);
        expect(vm.getSnapshot()).toMatchSnapshot();
        expect(client.getUrlPreview).not.toHaveBeenCalled();
    });
    it("should ignore media when mediaVisible is false", async () => {
        const { vm, client } = getViewModel({
            mediaVisible: false,
            visible: true,
            showPreview: true,
            urlPreviewKind: "fetchonly",
        });
        client.getUrlPreview.mockResolvedValueOnce({
            "og:title": "This is an example!",
            "og:type": "document",
            "og:url": "https://example.org",
            "og:image": IMAGE_MXC,
            "og:image:height": 128,
            "og:image:width": 128,
            "matrix:image:size": 10000,
        });
        const msg = document.createElement("div");
        msg.innerHTML = '<a href="https://example.org">Test</a>';
        await vm.updateEventElement(msg);
        expect(vm.getSnapshot()).toMatchSnapshot();
        // eslint-disable-next-line no-restricted-properties
        expect(client.mxcUrlToHttp).not.toHaveBeenCalled();
    });
    it("should deduplicate multiple versions of the same URL", async () => {
        const { vm, client } = getViewModel();
        client.getUrlPreview.mockResolvedValueOnce(BASIC_PREVIEW_OGDATA);
        const msg = document.createElement("div");
        msg.innerHTML =
            '<a href="https://example.org">Test</a><a href="https://example.org">Test</a><a href="https://example.org">Test</a>';
        await vm.updateEventElement(msg);
        expect(vm.getSnapshot()).toMatchSnapshot();
        expect(client.getUrlPreview).toHaveBeenCalledTimes(1);
    });
    it("should ignore failed previews", async () => {
        const { vm, client } = getViewModel();
        client.getUrlPreview.mockRejectedValue(new Error("Forced test failure"));
        const msg = document.createElement("div");
        msg.innerHTML = '<a href="https://example.org">Test</a>';
        await vm.updateEventElement(msg);
        expect(vm.getSnapshot()).toMatchSnapshot();
    });
    it("should handle image clicks", async () => {
        const { vm, client, onImageClicked } = getViewModel();
        client.getUrlPreview.mockResolvedValueOnce({
            "og:title": "This is an example!",
            "og:type": "document",
            "og:url": "https://example.org",
            "og:image": IMAGE_MXC,
            "og:image:height": 128,
            "og:image:width": 128,
            "matrix:image:size": 10000,
        });
        // eslint-disable-next-line no-restricted-properties
        client.mxcUrlToHttp.mockImplementation((url) => {
            expect(url).toEqual(IMAGE_MXC);
            return "https://example.org/image/src";
        });
        const msg = document.createElement("div");
        msg.innerHTML = '<a href="https://example.org">Test</a>';
        await vm.updateEventElement(msg);
        const { previews } = vm.getSnapshot();
        vm.onImageClick(previews[0]);
        expect(onImageClicked).toHaveBeenCalled();
    });
    it("should handle being hidden and shown by the user", async () => {
        const { vm, client } = getViewModel();
        client.getUrlPreview.mockResolvedValueOnce(BASIC_PREVIEW_OGDATA);
        const msg = document.createElement("div");
        msg.innerHTML = '<a href="https://example.org">Test</a>';
        await vm.updateEventElement(msg);
        await vm.onHideClick("https://example.org");
        expect(vm.getSnapshot()).toMatchSnapshot();

        await vm.onShowClick();
        expect(vm.getSnapshot()).toMatchSnapshot();
    });
    it("should hide only the closed preview and remember it", async () => {
        const { vm, client } = getViewModel();
        client.getUrlPreview.mockImplementation(async (url: string) => ({ ...BASIC_PREVIEW_OGDATA, "og:url": url }));
        const msg = document.createElement("div");
        msg.innerHTML = '<a href="https://example.org">One</a> <a href="https://example.com">Two</a>';
        await vm.updateEventElement(msg);
        expect(vm.getSnapshot().previews.map((p) => p.link)).toEqual(["https://example.org", "https://example.com"]);

        await vm.onHideClick("https://example.org");

        expect(vm.getSnapshot().previews.map((p) => p.link)).toEqual(["https://example.com"]);
        expect(vm.getSnapshot().totalPreviewCount).toBe(1);
        expect(localStorage.getItem("hide_preview_$id")).toBe(JSON.stringify(["https://example.org"]));

        // A fresh view model for the same event, as after a reload, keeps it closed.
        const { vm: reloaded, client: reloadedClient } = getViewModel();
        reloadedClient.getUrlPreview.mockImplementation(async (url: string) => ({
            ...BASIC_PREVIEW_OGDATA,
            "og:url": url,
        }));
        await reloaded.updateEventElement(msg);
        expect(reloaded.getSnapshot().previews.map((p) => p.link)).toEqual(["https://example.com"]);
    });
    it("should keep every preview hidden when the older all-or-nothing flag is stored", async () => {
        localStorage.setItem("hide_preview_$id", "1");
        const { vm, client } = getViewModel();
        client.getUrlPreview.mockResolvedValue(BASIC_PREVIEW_OGDATA);
        const msg = document.createElement("div");
        msg.innerHTML = '<a href="https://example.org">Test</a>';
        await vm.updateEventElement(msg);

        expect(vm.isPreviewHiddenByUser).toBe(true);
        expect(vm.getSnapshot().previews).toEqual([]);
    });
    it("should hide a preview if the message requests it", async () => {
        const { vm, client } = getViewModel({
            showPreview: false,
            mediaVisible: true,
            visible: true,
            urlPreviewKind: "fetchonly",
        });
        client.getUrlPreview.mockResolvedValueOnce(BASIC_PREVIEW_OGDATA);
        const msg = document.createElement("div");
        msg.innerHTML = '<a href="https://example.org">Test</a>';
        await vm.updateEventElement(msg);
        expect(vm.getSnapshot()).toMatchInlineSnapshot(`
{
  "overPreviewLimit": false,
  "previews": [],
  "previewsLimited": false,
  "totalPreviewCount": 0,
}
`);
    });

    it.each([
        { text: "", href: "", hasPreview: false },
        { text: "test", href: "noprotocol.example.org", hasPreview: false },
        { text: "matrix link", href: "https://matrix.to", hasPreview: false },
        { text: "email", href: "mailto:example.org", hasPreview: false },
        { text: "", href: "https://example.org", hasPreview: true },
    ])("handles different kinds of links %s", async (item) => {
        const { vm, client } = getViewModel();
        client.getUrlPreview.mockResolvedValueOnce(BASIC_PREVIEW_OGDATA);
        const msg = document.createElement("div");
        msg.innerHTML = `<a href="${item.href}">${item.text}</a>`;
        await vm.updateEventElement(msg);
        expect(vm.getSnapshot().previews).toHaveLength(item.hasPreview ? 1 : 0);
    });

    describe("bundled link previews (MSC4095)", () => {
        afterEach(() => {
            // Clear local storage used by VM when hiding previews.
            localStorage.clear();
        });

        it("should render bundled previews when the message is text and the bundle is enabled", async () => {
            const { vm, client } = getViewModel({
                urlPreviewKind: "preferbundled",
                content: {
                    msgtype: MsgType.Text,
                    body: `${BUNDLE_PREVIEW_ONE["matrix:matched_url"]} ${BUNDLE_PREVIEW_TWO["matrix:matched_url"]}`,
                    [BUNDLED_URL_PREVIEWS]: [BUNDLE_PREVIEW_ONE, BUNDLE_PREVIEW_TWO],
                },
            });
            const msg = document.createElement("div");
            msg.innerHTML = '<a href="https://example.org/1">Test1</a><a href="https://example.org/2">Test2</a>';
            await vm.updateEventElement(msg);
            const { previews } = vm.getSnapshot();
            expect(previews).toMatchObject([
                {
                    link: "https://example.org/1",
                    title: "Bundled one",
                    description: "First bundled preview",
                    siteName: "example.org",
                    ogUrl: "https://example.org/1",
                },
                {
                    link: "https://example.org/2",
                    title: "Bundled two",
                    description: "Second bundled preview",
                    siteName: "example.org",
                    ogUrl: "https://example.org/2",
                },
            ]);
            // Bundled previews are provided inline and must not trigger network fetches.
            expect(client.getUrlPreview).not.toHaveBeenCalled();
        });

        it("should render an image for a bundled preview", async () => {
            const { vm, client } = getViewModel({
                urlPreviewKind: "preferbundled",
                content: {
                    msgtype: MsgType.Text,
                    body: BUNDLE_PREVIEW_WITH_IMAGE["matrix:matched_url"],
                    [BUNDLED_URL_PREVIEWS]: [BUNDLE_PREVIEW_WITH_IMAGE],
                },
            });
            // eslint-disable-next-line no-restricted-properties
            client.mxcUrlToHttp.mockReturnValue("https://example.org/image/src");
            const msg = document.createElement("div");
            msg.innerHTML = '<a href="https://example.org/image">Test</a>';
            await vm.updateEventElement(msg);
            const { previews } = vm.getSnapshot();
            expect(previews).toHaveLength(1);
            expect(previews[0].image).toMatchObject({
                mxcImageFull: IMAGE_MXC,
                imageType: "image/png",
                width: 128,
                height: 128,
            });
            expect(client.getUrlPreview).not.toHaveBeenCalled();
        });

        it("should limit bundled previews and reveal the rest when the limit is toggled", async () => {
            const { vm, client } = getViewModel({
                urlPreviewKind: "preferbundled",
                content: {
                    msgtype: MsgType.Text,
                    body: `${BUNDLE_PREVIEW_ONE["matrix:matched_url"]} ${BUNDLE_PREVIEW_TWO["matrix:matched_url"]} ${BUNDLE_PREVIEW_THREE["matrix:matched_url"]}`,
                    [BUNDLED_URL_PREVIEWS]: [BUNDLE_PREVIEW_ONE, BUNDLE_PREVIEW_TWO, BUNDLE_PREVIEW_THREE],
                },
            });
            const msg = document.createElement("div");
            msg.innerHTML =
                '<a href="https://example.org/1">Test1</a><a href="https://example.org/2">Test2</a><a href="https://example.org/3">Test3</a>';
            await vm.updateEventElement(msg);

            let snapshot = vm.getSnapshot();
            expect(snapshot.previews).toHaveLength(MAX_PREVIEWS_WHEN_LIMITED);
            expect(snapshot.previewsLimited).toBe(true);
            expect(snapshot.overPreviewLimit).toBe(true);

            await vm.onTogglePreviewLimit();
            snapshot = vm.getSnapshot();
            expect(snapshot.previews).toHaveLength(3);
            expect(snapshot.previewsLimited).toBe(false);
            expect(client.getUrlPreview).not.toHaveBeenCalled();
        });

        it("should fetch previews instead of using the bundle when the bundle setting is disabled", async () => {
            const { vm, client } = getViewModel({
                urlPreviewKind: "fetchonly",
                content: {
                    msgtype: MsgType.Text,
                    [BUNDLED_URL_PREVIEWS]: [BUNDLE_PREVIEW_ONE],
                },
            });
            client.getUrlPreview.mockResolvedValueOnce(BASIC_PREVIEW_OGDATA);
            const msg = document.createElement("div");
            msg.innerHTML = '<a href="https://example.org/1">Test1</a>';
            await vm.updateEventElement(msg);
            const { previews } = vm.getSnapshot();
            expect(client.getUrlPreview).toHaveBeenCalledWith("https://example.org/1", expect.anything());
            // The fetched preview wins over the ignored bundle entry.
            expect(previews).toMatchObject([{ title: "This is an example!" }]);
        });

        it("should fetch previews instead of using the bundle when the message is not a text message", async () => {
            const { vm, client } = getViewModel({
                urlPreviewKind: "preferbundled",
                content: {
                    msgtype: MsgType.Notice,
                    [BUNDLED_URL_PREVIEWS]: [BUNDLE_PREVIEW_ONE],
                },
            });
            client.getUrlPreview.mockResolvedValueOnce(BASIC_PREVIEW_OGDATA);
            const msg = document.createElement("div");
            msg.innerHTML = '<a href="https://example.org/1">Test1</a>';
            await vm.updateEventElement(msg);
            const { previews } = vm.getSnapshot();
            expect(client.getUrlPreview).toHaveBeenCalledWith("https://example.org/1", expect.anything());
            expect(previews).toMatchObject([{ title: "This is an example!" }]);
        });

        // Messages sent before MSC4095 was accepted use different field names.
        it.each([
            { name: "a full entry", entry: BUNDLE_PREVIEW_ONE },
            { name: "a bare matched URL", entry: { "matrix:matched_url": BUNDLE_PREVIEW_ONE["matrix:matched_url"] } },
        ])("should not render $name from the bundle when previews are hidden", async ({ entry }) => {
            const { vm, client } = getViewModel({
                visible: false,
                urlPreviewKind: "preferbundled",
                content: {
                    msgtype: MsgType.Text,
                    body: BUNDLE_PREVIEW_ONE["matrix:matched_url"],
                    [BUNDLED_URL_PREVIEWS]: [entry],
                },
            });
            client.getUrlPreview.mockResolvedValue(BASIC_PREVIEW_OGDATA);
            const msg = document.createElement("div");
            msg.innerHTML = '<a href="https://example.org/1">Test1</a>';
            await vm.updateEventElement(msg);
            expect(vm.getSnapshot().previews).toEqual([]);
            expect(client.getUrlPreview).not.toHaveBeenCalled();
        });

        it("should not render bundled previews once the user hides them", async () => {
            const { vm } = getViewModel({
                urlPreviewKind: "preferbundled",
                content: {
                    msgtype: MsgType.Text,
                    body: BUNDLE_PREVIEW_ONE["matrix:matched_url"],
                    [BUNDLED_URL_PREVIEWS]: [BUNDLE_PREVIEW_ONE],
                },
            });
            const msg = document.createElement("div");
            msg.innerHTML = '<a href="https://example.org/1">Test1</a>';
            await vm.updateEventElement(msg);
            expect(vm.getSnapshot().previews).toHaveLength(1);

            await vm.onHideClick(BUNDLE_PREVIEW_ONE["matrix:matched_url"]);
            expect(vm.getSnapshot().previews).toEqual([]);
        });

        it("should render bundled previews sent in the unstable format", async () => {
            const { vm, client } = getViewModel({
                urlPreviewKind: "bundledonly",
                content: {
                    msgtype: MsgType.Text,
                    body: "https://example.org/old",
                    [UNSTABLE_BUNDLED_URL_PREVIEWS]: [
                        { "matched_url": "https://example.org/old", "og:title": "Bundled in the unstable format" },
                    ],
                },
            });
            const msg = document.createElement("div");
            msg.innerHTML = '<a href="https://example.org/old">Test1</a>';
            await vm.updateEventElement(msg);

            expect(vm.getSnapshot().previews).toMatchObject([
                { link: "https://example.org/old", title: "Bundled in the unstable format" },
            ]);
            expect(client.getUrlPreview).not.toHaveBeenCalled();
        });

        it("should not ask the server to resolve a bare matched URL when bundled previews only", async () => {
            const { vm, client } = getViewModel({
                urlPreviewKind: "bundledonly",
                content: {
                    msgtype: MsgType.Text,
                    body: BUNDLE_PREVIEW_ONE["matrix:matched_url"],
                    [BUNDLED_URL_PREVIEWS]: [{ "matrix:matched_url": BUNDLE_PREVIEW_ONE["matrix:matched_url"] }],
                },
            });
            const msg = document.createElement("div");
            msg.innerHTML = '<a href="https://example.org/1">Test1</a>';
            await vm.updateEventElement(msg);
            const { previews } = vm.getSnapshot();
            expect(client.getUrlPreview).not.toHaveBeenCalled();
            expect(previews).toEqual([]);
        });

        // A message sent before the sender had bundling enabled carries no bundle at all, and in
        // "bundledonly" there is no server fallback to fill it in, so it simply has no previews.
        it("should render no previews when bundled previews only and the message has no bundle", async () => {
            const { vm, client } = getViewModel({
                urlPreviewKind: "bundledonly",
                content: { msgtype: MsgType.Text, body: "https://example.org" },
            });
            const msg = document.createElement("div");
            msg.innerHTML = '<a href="https://example.org">Test</a>';
            await vm.updateEventElement(msg);

            expect(client.getUrlPreview).not.toHaveBeenCalled();
            expect(vm.getSnapshot().previews).toEqual([]);
        });

        // An image whose decryption throws must not take the whole preview group down with it.
        it("should drop a bundled preview that throws rather than failing them all", async () => {
            vi.spyOn(UrlPreviewFetcher.prototype, "previewFromBundle").mockImplementation(async (single) => {
                if (single["matrix:matched_url"] === BUNDLE_PREVIEW_ONE["matrix:matched_url"]) {
                    throw new Error("Forced test failure");
                }
                return {
                    link: single["matrix:matched_url"],
                    title: "Bundled two",
                    siteName: "example.org",
                    showTooltipOnLink: false,
                };
            });

            const { vm } = getViewModel({
                urlPreviewKind: "preferbundled",
                content: {
                    msgtype: MsgType.Text,
                    body: `${BUNDLE_PREVIEW_ONE["matrix:matched_url"]} ${BUNDLE_PREVIEW_TWO["matrix:matched_url"]}`,
                    [BUNDLED_URL_PREVIEWS]: [BUNDLE_PREVIEW_ONE, BUNDLE_PREVIEW_TWO],
                },
            });
            const msg = document.createElement("div");
            msg.innerHTML = '<a href="https://example.org/1">Test1</a><a href="https://example.org/2">Test2</a>';
            await vm.updateEventElement(msg);

            expect(vm.getSnapshot().previews).toMatchObject([
                { link: BUNDLE_PREVIEW_TWO["matrix:matched_url"], title: "Bundled two" },
            ]);
            vi.mocked(UrlPreviewFetcher.prototype.previewFromBundle).mockRestore();
        });

        it("should drop a fetched preview that throws rather than failing them all", async () => {
            vi.spyOn(UrlPreviewFetcher.prototype, "fetchPreview").mockImplementation(async (link) => {
                if (link === "https://example.org/1") throw new Error("Forced test failure");
                return { link, title: "Fetched two", siteName: "example.org", showTooltipOnLink: false };
            });

            const { vm } = getViewModel({ urlPreviewKind: "fetchonly" });
            const msg = document.createElement("div");
            msg.innerHTML = '<a href="https://example.org/1">Test1</a><a href="https://example.org/2">Test2</a>';
            await vm.updateEventElement(msg);

            expect(vm.getSnapshot().previews).toMatchObject([{ link: "https://example.org/2", title: "Fetched two" }]);
            vi.mocked(UrlPreviewFetcher.prototype.fetchPreview).mockRestore();
        });

        describe("with a bundle", () => {
            it("should take its links from the bundle rather than from the rendered message", async () => {
                const { vm, client } = getViewModel({
                    urlPreviewKind: "preferbundled",
                    content: {
                        msgtype: MsgType.Text,
                        body: `${BUNDLE_PREVIEW_ONE["matrix:matched_url"]} ${BUNDLE_PREVIEW_TWO["matrix:matched_url"]}`,
                        [BUNDLED_URL_PREVIEWS]: [BUNDLE_PREVIEW_ONE, BUNDLE_PREVIEW_TWO],
                    },
                });
                // The rendered message carries a link that the bundle does not, so if the links came
                // from the DOM the preview count and total would be three rather than two.
                const msg = document.createElement("div");
                msg.innerHTML =
                    '<a href="https://example.org/1">Test1</a><a href="https://example.org/2">Test2</a><a href="https://example.org/3">Test3</a>';
                await vm.updateEventElement(msg);

                const snapshot = vm.getSnapshot();
                expect(snapshot.previews).toMatchObject([
                    { link: BUNDLE_PREVIEW_ONE["matrix:matched_url"], title: "Bundled one" },
                    { link: BUNDLE_PREVIEW_TWO["matrix:matched_url"], title: "Bundled two" },
                ]);
                expect(snapshot.totalPreviewCount).toBe(2);
                expect(snapshot.overPreviewLimit).toBe(false);
                expect(client.getUrlPreview).not.toHaveBeenCalled();
            });

            it("should recompute even when the rendered links have not changed", async () => {
                const { vm } = getViewModel({
                    urlPreviewKind: "preferbundled",
                    content: {
                        msgtype: MsgType.Text,
                        body: BUNDLE_PREVIEW_ONE["matrix:matched_url"],
                        [BUNDLED_URL_PREVIEWS]: [BUNDLE_PREVIEW_ONE],
                    },
                });
                const msg = document.createElement("div");
                msg.innerHTML = '<a href="https://example.org/1">Test1</a>';

                await vm.updateEventElement(msg);
                expect(vm.getSnapshot().previews).toHaveLength(1);

                // The bundle path bypasses the "links unchanged" short circuit, so a second call
                // still produces the same previews rather than leaving a stale snapshot.
                await vm.updateEventElement(msg);
                expect(vm.getSnapshot().previews).toMatchObject([
                    { link: BUNDLE_PREVIEW_ONE["matrix:matched_url"], title: "Bundled one" },
                ]);
            });

            it("should fall back to the rendered links when the message has no bundle", async () => {
                const { vm, client } = getViewModel({
                    urlPreviewKind: "preferbundled",
                    content: {
                        msgtype: MsgType.Text,
                        body: "https://example.org",
                    },
                });
                client.getUrlPreview.mockResolvedValueOnce(BASIC_PREVIEW_OGDATA);
                const msg = document.createElement("div");
                msg.innerHTML = '<a href="https://example.org">Test</a>';
                await vm.updateEventElement(msg);

                expect(client.getUrlPreview).toHaveBeenCalledWith("https://example.org", expect.anything());
                expect(vm.getSnapshot().previews).toMatchObject([{ title: "This is an example!" }]);
            });
        });
    });
});
