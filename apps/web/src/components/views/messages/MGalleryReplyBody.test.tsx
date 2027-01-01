/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "test-utils-rtl";
import { MatrixEvent } from "matrix-js-sdk/src/matrix";

import { MGalleryReplyBody } from "./MGalleryReplyBody";
import { type IBodyProps } from "./IBodyProps";

vi.mock("./TextualBodyFactory", () => ({
    __esModule: true,
    TextualBodyFactory: (props: IBodyProps) => <div data-testid="textual-body">{props.mxEvent.getContent().body}</div>,
}));

const image = { itemtype: "m.image", body: "a.png", url: "mxc://server/a" };

function mkGallery(content: Record<string, unknown>): MatrixEvent {
    return new MatrixEvent({
        type: "m.room.message",
        event_id: "$gallery",
        room_id: "!room:server",
        sender: "@alice:server",
        content: { msgtype: "m.gallery", body: "", ...content },
    });
}

describe("MGalleryReplyBody", () => {
    it("renders the caption", () => {
        render(<MGalleryReplyBody mxEvent={mkGallery({ body: "Holiday", itemtypes: [image] })} />);

        expect(screen.getByTestId("textual-body")).toHaveTextContent("Holiday");
    });

    it("renders the number of items when there is no caption", () => {
        render(<MGalleryReplyBody mxEvent={mkGallery({ itemtypes: [image, image] })} />);

        expect(screen.getByText("2 items")).toBeInTheDocument();
        expect(screen.queryByTestId("textual-body")).not.toBeInTheDocument();
    });

    it("renders no items for content without a list of items", () => {
        render(<MGalleryReplyBody mxEvent={mkGallery({})} />);

        expect(screen.getByText("0 items")).toBeInTheDocument();
    });
});
