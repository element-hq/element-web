/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, type RenderResult } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { type MatrixClient, MatrixEvent, type Room } from "matrix-js-sdk/src/matrix";
import { mkRoom, stubClient } from "test-utils";

import MessageEvent from "./MessageEvent";
import { type IBodyProps } from "./IBodyProps";
import MatrixClientContext from "../../../contexts/MatrixClientContext";
import { MediaEventHelper } from "../../../utils/MediaEventHelper";
import { ModuleApi } from "../../../modules/Api";

const { imageBody } = vi.hoisted(() => ({ imageBody: vi.fn() }));

vi.mock("./MBodyFactory", () => ({
    __esModule: true,
    DecryptionFailureBodyFactory: () => <div data-testid="decryption-failure-body" />,
    FileBodyFactory: () => <div data-testid="file-body" />,
    ImageBodyFactory: (props: IBodyProps) => {
        imageBody(props);
        return <div data-testid="image-body">{props.mxEvent.getContent().body}</div>;
    },
    RedactedBodyFactory: () => <div data-testid="redacted-body" />,
    VideoBodyFactory: () => <div data-testid="video-body" />,
    renderMBody: () => <div data-testid="file-body" />,
}));

vi.mock("./TextualBodyFactory", () => ({
    __esModule: true,
    TextualBodyFactory: (props: IBodyProps) => <div data-testid="textual-body">{props.mxEvent.getContent().body}</div>,
}));

vi.mock("./MVoiceOrAudioBody", () => ({
    __esModule: true,
    default: () => <div data-testid="audio-body" />,
}));

const image = (name: string): Record<string, unknown> => ({
    itemtype: "m.image",
    body: name,
    url: `mxc://server/${name}`,
    info: { mimetype: "image/png", w: 10, h: 10 },
});

const encryptedFile = (name: string): Record<string, unknown> => ({
    url: `mxc://server/${name}`,
    key: { kty: "oct", key_ops: ["encrypt", "decrypt"], alg: "A256CTR", k: "key", ext: true },
    iv: "iv",
    hashes: { sha256: "hash" },
    v: "v2",
});

describe("MGalleryBody", () => {
    let client: MatrixClient;
    let room: Room;

    const mkGallery = (content: Record<string, unknown>, msgtype = "dm.filament.gallery"): MatrixEvent =>
        new MatrixEvent({
            type: "m.room.message",
            event_id: "$gallery",
            room_id: room.roomId,
            sender: "@alice:server",
            origin_server_ts: 1,
            content: { msgtype, body: "", ...content },
        });

    const renderEvent = (mxEvent: MatrixEvent): RenderResult =>
        render(
            <MatrixClientContext.Provider value={client}>
                <MessageEvent mxEvent={mxEvent} />
            </MatrixClientContext.Provider>,
        );

    beforeEach(() => {
        client = stubClient();
        room = mkRoom(client, "!room:server");
        vi.spyOn(client, "getRoom").mockReturnValue(room);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        imageBody.mockReset();
    });

    it.each(["m.gallery", "dm.filament.gallery"])("renders every item of a %s message", (msgtype) => {
        renderEvent(mkGallery({ itemtypes: [image("a.png"), image("b.png"), image("c.png")] }, msgtype));

        expect(screen.getAllByRole("listitem")).toHaveLength(3);
        expect(screen.getAllByTestId("image-body").map((el) => el.textContent)).toEqual(["a.png", "b.png", "c.png"]);
    });

    it("renders each item type with its own body", () => {
        renderEvent(
            mkGallery({
                itemtypes: [
                    image("a.png"),
                    { itemtype: "m.video", body: "b.mp4", url: "mxc://server/b", info: { mimetype: "video/mp4" } },
                    { itemtype: "m.audio", body: "c.ogg", url: "mxc://server/c", info: { mimetype: "audio/ogg" } },
                    { itemtype: "m.file", body: "d.pdf", url: "mxc://server/d" },
                ],
            }),
        );

        expect(screen.getByTestId("image-body")).toBeInTheDocument();
        expect(screen.getByTestId("video-body")).toBeInTheDocument();
        expect(screen.getByTestId("audio-body")).toBeInTheDocument();
        expect(screen.getByTestId("file-body")).toBeInTheDocument();
    });

    it("gives each item its own media helper, and destroys them on unmount", () => {
        const destroy = vi.spyOn(MediaEventHelper.prototype, "destroy");
        const { unmount } = renderEvent(mkGallery({ itemtypes: [image("a.png"), image("b.png")] }));

        const helpers = imageBody.mock.calls.map(([props]) => props.mediaEventHelper);
        expect(helpers[0]).toBeInstanceOf(MediaEventHelper);
        expect(helpers[0].media.srcMxc).toBe("mxc://server/a.png");
        expect(helpers[1].media.srcMxc).toBe("mxc://server/b.png");

        unmount();
        expect(destroy).toHaveBeenCalledTimes(2);
    });

    it("renders encrypted items", () => {
        renderEvent(
            mkGallery({
                itemtypes: [
                    {
                        itemtype: "m.image",
                        body: "a.png",
                        file: encryptedFile("a"),
                        info: {
                            mimetype: "image/png",
                            thumbnail_file: encryptedFile("a-thumb"),
                            thumbnail_info: { mimetype: "image/png" },
                        },
                    },
                ],
            }),
        );

        const { mxEvent, mediaEventHelper } = imageBody.mock.calls[0][0];
        expect(mxEvent.getId()).toBe("$gallery");
        expect(mediaEventHelper.media.isEncrypted).toBe(true);
        expect(mediaEventHelper.media.srcMxc).toBe("mxc://server/a");
        expect(mediaEventHelper.media.thumbnailMxc).toBe("mxc://server/a-thumb");
    });

    it("renders the caption once", () => {
        renderEvent(mkGallery({ body: "Holiday", itemtypes: [image("a.png"), image("b.png")] }));

        expect(screen.getAllByTestId("textual-body")).toHaveLength(1);
        expect(screen.getByTestId("textual-body")).toHaveTextContent("Holiday");
    });

    it("renders no caption when the body is empty", () => {
        renderEvent(mkGallery({ body: " ", itemtypes: [image("a.png")] }));

        expect(screen.queryByTestId("textual-body")).not.toBeInTheDocument();
    });

    it("renders an image whose file type does not match as a file", () => {
        renderEvent(mkGallery({ itemtypes: [{ ...image("a.png"), body: "a.exe", filename: "a.exe" }] }));

        expect(screen.queryByTestId("image-body")).not.toBeInTheDocument();
        expect(screen.getByTestId("file-body")).toBeInTheDocument();
    });

    it("renders unknown item types with media as files and skips the others", () => {
        renderEvent(
            mkGallery({
                itemtypes: [
                    { itemtype: "org.example.model", body: "a.glb", url: "mxc://server/a" },
                    { itemtype: "org.example.text", body: "hello" },
                ],
            }),
        );

        expect(screen.getAllByRole("listitem")).toHaveLength(1);
        expect(screen.getByTestId("file-body")).toBeInTheDocument();
    });

    it.each([
        ["missing", {}],
        ["not a list", { itemtypes: { itemtype: "m.image" } }],
    ])("falls back to the unknown body when the items are %s", (_, content) => {
        const { container } = renderEvent(mkGallery({ body: "Holiday", ...content }));

        expect(container.querySelector(".mx_UnknownBody")).toHaveTextContent("Holiday");
        expect(screen.queryByRole("list")).not.toBeInTheDocument();
    });

    it("shows the first five images, the others once asked to, and only the first five again after", async () => {
        renderEvent(mkGallery({ itemtypes: ["a", "b", "c", "d", "e", "f", "g"].map((n) => image(`${n}.png`)) }));

        const tiles = screen.getAllByRole("listitem");
        expect(tiles).toHaveLength(5);
        expect(tiles[4]).toHaveTextContent("e.png+2");
        expect(screen.getAllByTestId("image-body").map((el) => el.textContent)).toEqual([
            "a.png",
            "b.png",
            "c.png",
            "d.png",
            "e.png",
        ]);

        await userEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
        expect(screen.getAllByRole("listitem")).toHaveLength(7);
        expect(screen.getAllByTestId("image-body")).toHaveLength(7);

        await userEvent.click(screen.getByRole("button", { name: "Show less" }));
        expect(screen.getAllByRole("listitem")).toHaveLength(5);
        expect(screen.getByRole("button", { name: "Show 2 more" })).toHaveFocus();
    });

    it("shows the first five items of a list, and only renders those", async () => {
        const audio = (name: string): Record<string, unknown> => ({
            itemtype: "m.audio",
            body: name,
            url: `mxc://server/${name}`,
            info: { mimetype: "audio/ogg" },
        });
        renderEvent(mkGallery({ itemtypes: Array.from({ length: 300 }, (_, i) => audio(`${i}.ogg`)) }));

        expect(screen.getAllByTestId("audio-body")).toHaveLength(5);
        await userEvent.click(screen.getByRole("button", { name: "Show 95 more" }));
        // Galleries are cut to their first hundred items
        expect(screen.getAllByTestId("audio-body")).toHaveLength(100);
    });

    it("shows every item when exporting", () => {
        render(
            <MatrixClientContext.Provider value={client}>
                <MessageEvent
                    mxEvent={mkGallery({ itemtypes: ["a", "b", "c", "d", "e", "f"].map((n) => image(`${n}.png`)) })}
                    forExport={true}
                />
            </MatrixClientContext.Provider>,
        );

        expect(screen.getAllByRole("listitem")).toHaveLength(6);
        expect(screen.queryByRole("button", { name: /more|less/ })).not.toBeInTheDocument();
    });

    it("shows images and videos as tiles, and lists galleries with other items", () => {
        const video = { itemtype: "m.video", body: "b.mp4", url: "mxc://server/b", info: { mimetype: "video/mp4" } };
        const { container, unmount } = renderEvent(mkGallery({ itemtypes: [image("a.png"), video] }));
        expect(container.querySelectorAll(".mx_MGalleryBody_tile")).toHaveLength(2);
        unmount();

        const file = { itemtype: "m.file", body: "c.pdf", url: "mxc://server/c" };
        const list = renderEvent(mkGallery({ itemtypes: [image("a.png"), file] }));
        expect(list.getAllByRole("listitem")).toHaveLength(2);
        expect(list.container.querySelector(".mx_MGalleryBody_tile")).toBeNull();
    });

    it("does not show the captions of single items", () => {
        renderEvent(mkGallery({ itemtypes: [{ ...image("a.png"), body: "Item caption", filename: "a.png" }] }));

        expect(screen.getByTestId("image-body")).toHaveTextContent("a.png");
        expect(screen.queryByText("Item caption")).not.toBeInTheDocument();
    });

    it("shows an error in place of an item that fails to render, and still shows the others", () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        imageBody.mockImplementation((props: IBodyProps) => {
            if (props.mxEvent.getContent().body === "broken.png") throw new Error("broken");
        });

        renderEvent(mkGallery({ itemtypes: [image("a.png"), image("broken.png"), image("c.png")] }));

        expect(screen.getAllByRole("listitem")).toHaveLength(3);
        expect(screen.getAllByTestId("image-body").map((el) => el.textContent)).toEqual(["a.png", "c.png"]);
        expect(screen.getByText("Can't load this message")).toBeInTheDocument();
    });

    it("passes each item through the module message renderers", () => {
        const renderMessage = vi
            .spyOn(ModuleApi.instance.customComponents, "renderMessage")
            .mockImplementation(({ mxEvent }, original) =>
                mxEvent.getContent().body === "b.png" ? <div data-testid="module-gate" /> : (original?.() ?? null),
            );

        renderEvent(mkGallery({ itemtypes: [image("a.png"), image("b.png")] }));

        expect(renderMessage.mock.calls.map(([{ mxEvent }]) => mxEvent.getContent().body)).toEqual(["a.png", "b.png"]);
        // The module replaced the second item, and rendered the first one as usual
        expect(screen.getByTestId("module-gate")).toBeInTheDocument();
        expect(screen.getAllByTestId("image-body").map((el) => el.textContent)).toEqual(["a.png"]);
    });

    it("updates when the gallery is edited", async () => {
        const gallery = mkGallery({ itemtypes: [image("a.png"), image("b.png")] });
        const { rerender } = renderEvent(gallery);
        expect(screen.getAllByTestId("image-body")).toHaveLength(2);

        // An edit that turns the gallery into a list of files, as m.replace does: same event, new content
        const edit = new MatrixEvent({
            type: "m.room.message",
            event_id: "$edit",
            room_id: room.roomId,
            sender: "@alice:server",
            content: {
                "msgtype": "dm.filament.gallery",
                "body": "* Edited",
                "m.new_content": {
                    msgtype: "dm.filament.gallery",
                    body: "Edited",
                    itemtypes: [image("a.png"), { itemtype: "m.file", body: "c.pdf", url: "mxc://server/c" }],
                },
                "m.relates_to": { rel_type: "m.replace", event_id: "$gallery" },
            },
        });
        gallery.makeReplaced(edit);
        rerender(
            <MatrixClientContext.Provider value={client}>
                <MessageEvent mxEvent={gallery} replacingEventId="$edit" />
            </MatrixClientContext.Provider>,
        );

        await screen.findByTestId("file-body");
        expect(screen.getAllByTestId("image-body")).toHaveLength(1);
        expect(screen.getByTestId("textual-body")).toHaveTextContent("Edited");
        // The layout follows the new items: a list rather than a grid
        expect(document.querySelector(".mx_MGalleryBody_tile")).toBeNull();
    });

    it("updates when the gallery is replaced", () => {
        const { rerender } = renderEvent(mkGallery({ itemtypes: [image("a.png")] }));
        expect(screen.getAllByTestId("image-body")).toHaveLength(1);

        rerender(
            <MatrixClientContext.Provider value={client}>
                <MessageEvent mxEvent={mkGallery({ itemtypes: [image("a.png"), image("b.png")] })} />
            </MatrixClientContext.Provider>,
        );
        expect(screen.getAllByTestId("image-body")).toHaveLength(2);
    });
});
