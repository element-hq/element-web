/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { type MatrixClient, TypedEventEmitter } from "matrix-js-sdk/src/matrix";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { act, render, within } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { mkRoom, mockPlatformPeg, stubClient, unmockPlatformPeg } from "test-utils";

import { PipWindowFrame } from "./PipWindowFrame";
import { SDKContext } from "../../contexts/SDKContext";
import { type SDKContextClass } from "../../contexts/SDKContextClass";
import MatrixClientContext from "../../contexts/MatrixClientContext";
import { type DocumentPipFrame, DocumentPipStoreEvent } from "../../stores/DocumentPipStore";
import { type ElementCall } from "../../models/Call";
import defaultDispatcher from "../../dispatcher/dispatcher";
import DMRoomMap from "../../utils/DMRoomMap";

describe("PipWindowFrame", () => {
    let client: MatrixClient;
    let store: TypedEventEmitter<DocumentPipStoreEvent, { [DocumentPipStoreEvent.Update]: () => void }> & {
        frame: DocumentPipFrame | null;
    };
    let frame: DocumentPipFrame;

    beforeEach(() => {
        client = stubClient();
        const room = mkRoom(client, "!example");
        room.name = "Call room";
        vi.mocked(client.getRoom).mockImplementation((roomId) => (roomId === room.roomId ? room : null));

        // The frame's elements stand in this document rather than in a window's: the test environment's
        // events and queries need a document that has a window.
        const root = document.createElement("div");
        const content = document.createElement("div");
        content.textContent = "the call";
        root.appendChild(content);
        document.body.appendChild(root);
        frame = {
            call: { widget: { id: "call-widget" }, roomId: room.roomId } as unknown as ElementCall,
            root,
            content,
        };

        store = Object.assign(new TypedEventEmitter(), { frame: null }) as typeof store;
        mockPlatformPeg({ focusWindow: vi.fn() });
        // The room avatar asks whether the room is a DM
        vi.spyOn(DMRoomMap, "shared").mockReturnValue({ getUserIdForRoomId: () => null } as unknown as DMRoomMap);
    });

    afterEach(() => {
        frame.root.remove();
        unmockPlatformPeg();
        vi.restoreAllMocks();
    });

    const renderFrame = (): ReturnType<typeof render> =>
        render(
            <SDKContext.Provider value={{ documentPipStore: store } as unknown as SDKContextClass}>
                <MatrixClientContext.Provider value={client}>
                    <PipWindowFrame />
                </MatrixClientContext.Provider>
            </SDKContext.Provider>,
        );

    it("renders nothing while no window needs a header", () => {
        const { container } = renderFrame();
        expect(container).toBeEmptyDOMElement();
        expect(frame.root.children).toHaveLength(1);
    });

    it("renders the header around the call, into the frame", () => {
        renderFrame();
        act(() => {
            store.frame = frame;
            store.emit(DocumentPipStoreEvent.Update);
        });

        const view = within(frame.root).getByTestId("widget-pip-container");
        expect(within(view).getByText("Call room")).toBeInTheDocument();
        expect(within(view).getByRole("button", { name: "Back" })).toBeInTheDocument();
        // The element holding the call was moved into the view
        expect(view.contains(frame.content)).toBe(true);
        expect(frame.content.textContent).toBe("the call");
    });

    it("goes back to the call view from the back button", async () => {
        const dispatchSpy = vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
        store.frame = frame;
        renderFrame();

        await userEvent.click(within(frame.root).getByRole("button", { name: "Back" }));

        expect(dispatchSpy).toHaveBeenCalledWith(expect.objectContaining({ view_call: true }));
    });

    it("removes the header when the window is gone", () => {
        store.frame = frame;
        renderFrame();
        expect(within(frame.root).queryByTestId("widget-pip-container")).not.toBeNull();

        act(() => {
            store.frame = null;
            store.emit(DocumentPipStoreEvent.Update);
        });

        expect(within(frame.root).queryByTestId("widget-pip-container")).toBeNull();
    });
});
