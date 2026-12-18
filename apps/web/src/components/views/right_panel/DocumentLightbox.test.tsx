/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React, { type JSX } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { EventType, MatrixEvent, MsgType, Room } from "matrix-js-sdk/src/matrix";

import { DocumentLightbox } from "./DocumentLightbox";
import { type DocumentMedia } from "../../../@types/document-viewer";
import { type DocumentViewerProps } from "../../../utils/documentViewer";
import { stubClient } from "../../../test/test-utils";

function FakeViewer({ media }: DocumentViewerProps): JSX.Element {
    return <div data-testid="fake-viewer">{media.name}</div>;
}

function mkMedia(name?: string): DocumentMedia {
    return { name, blob: vi.fn() };
}

function mkFileEvent(): MatrixEvent {
    return new MatrixEvent({
        room_id: "!room:example.org",
        sender: "@user:example.org",
        event_id: "$readme",
        type: EventType.RoomMessage,
        content: {
            body: "README.md",
            msgtype: MsgType.File,
            url: "mxc://example.org/readme",
            info: { mimetype: "text/markdown" },
        },
    });
}

describe("DocumentLightbox", () => {
    it("names the dialog after the file and shows it in the viewer it was given", () => {
        const media = mkMedia("README.md");

        render(<DocumentLightbox Viewer={FakeViewer} media={media} onFinished={vi.fn()} />);

        expect(screen.getByRole("dialog", { name: "README.md" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "README.md" })).toBeInTheDocument();
        expect(screen.getByTestId("fake-viewer")).toHaveTextContent("README.md");
    });

    it("falls back to a generic title for a file without a name", () => {
        render(<DocumentLightbox Viewer={FakeViewer} media={mkMedia()} onFinished={vi.fn()} />);

        expect(screen.getByRole("dialog", { name: "Document" })).toBeInTheDocument();
    });

    it("closes from the close button", async () => {
        const user = userEvent.setup();
        const onFinished = vi.fn();
        render(<DocumentLightbox Viewer={FakeViewer} media={mkMedia("a.md")} onFinished={onFinished} />);

        await user.click(screen.getByRole("button", { name: "Close" }));

        expect(onFinished).toHaveBeenCalledOnce();
    });

    it("closes on Escape", async () => {
        const user = userEvent.setup();
        const onFinished = vi.fn();
        render(<DocumentLightbox Viewer={FakeViewer} media={mkMedia("a.md")} onFinished={onFinished} />);

        screen.getByRole("dialog").focus();
        await user.keyboard("{Escape}");

        expect(onFinished).toHaveBeenCalledOnce();
    });

    it("closes when the backdrop is clicked, but not the document", () => {
        const onFinished = vi.fn();
        render(<DocumentLightbox Viewer={FakeViewer} media={mkMedia("a.md")} onFinished={onFinished} />);

        fireEvent.mouseDown(screen.getByTestId("fake-viewer"));
        expect(onFinished).not.toHaveBeenCalled();

        fireEvent.mouseDown(screen.getByTestId("fake-viewer").parentElement!.parentElement!);
        expect(onFinished).toHaveBeenCalledOnce();
    });

    it("closes when the event is redacted", () => {
        const client = stubClient();
        const onFinished = vi.fn();
        const mxEvent = mkFileEvent();
        render(
            <DocumentLightbox Viewer={FakeViewer} media={mkMedia("a.md")} mxEvent={mxEvent} onFinished={onFinished} />,
        );

        act(() => {
            mxEvent.makeRedacted(mxEvent, new Room(mxEvent.getRoomId()!, client, client.getSafeUserId()));
        });

        expect(onFinished).toHaveBeenCalled();
    });
});
