/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach, type MockedObject } from "vitest";
import React from "react";
import { render, screen, waitFor } from "test-utils-rtl";
import { EventType, MatrixEvent, type MatrixClient, MsgType } from "matrix-js-sdk/src/matrix";
import { stubClient, wrapInMatrixClientContext, mkRoom, wrapInSdkContext, TestSDKContext } from "test-utils";

import _RightPanel from "./RightPanel";
import { MatrixClientPeg } from "../../MatrixClientPeg";
import ResizeNotifier from "../../utils/ResizeNotifier";
import { Action } from "../../dispatcher/actions";
import dis from "../../dispatcher/dispatcher";
import DMRoomMap from "../../utils/DMRoomMap";
import SettingsStore from "../../settings/SettingsStore";
import { RightPanelPhases } from "../../stores/right-panel/RightPanelStorePhases";
import RightPanelStore from "../../stores/right-panel/RightPanelStore";
import { UPDATE_EVENT } from "../../stores/AsyncStore";
import { WidgetLayoutStore } from "../../stores/widgets/WidgetLayoutStore";
import { RoomPermalinkCreator } from "../../utils/permalinks/Permalinks";

const RightPanelBase = wrapInMatrixClientContext(_RightPanel);

describe("RightPanel", () => {
    const resizeNotifier = new ResizeNotifier();

    let cli: MockedObject<MatrixClient>;
    let context: TestSDKContext;
    let RightPanel: React.ComponentType<React.ComponentProps<typeof RightPanelBase>>;
    beforeEach(() => {
        stubClient();
        cli = vi.mocked(MatrixClientPeg.safeGet());
        DMRoomMap.makeShared(cli);
        context = new TestSDKContext();
        context._client = cli;
        RightPanel = wrapInSdkContext(RightPanelBase, context);
    });

    afterEach(async () => {
        const roomChanged = new Promise<void>((resolve) => {
            const ref = dis.register((payload) => {
                if (payload.action === Action.ActiveRoomChanged) {
                    dis.unregister(ref);
                    resolve();
                }
            });
        });
        dis.fire(Action.ViewHomePage); // Stop viewing any rooms
        await roomChanged;

        dis.fire(Action.OnLoggedOut, true); // Shut down the stores
        vi.restoreAllMocks();
        SettingsStore.reset();
    });

    const spinUpStores = async () => {
        // Selectively spin up the stores we need
        WidgetLayoutStore.instance.useUnitTestClient(cli);
        // @ts-ignore
        // This is private but it's the only way to selectively enable stores
        await WidgetLayoutStore.instance.onReady();

        // Make sure we start with a clean store
        RightPanelStore.instance.reset();
        RightPanelStore.instance.useUnitTestClient(cli);
        // @ts-ignore
        await RightPanelStore.instance.onReady();
    };

    const waitForRpsUpdate = () => new Promise<void>((resolve) => RightPanelStore.instance.once(UPDATE_EVENT, resolve));

    it("renders info from only one room during room changes", async () => {
        const r1 = mkRoom(cli, "r1");
        const r2 = mkRoom(cli, "r2");

        cli.getRoom.mockImplementation((roomId) => {
            if (roomId === "r1") return r1;
            if (roomId === "r2") return r2;
            return null;
        });

        // Set up right panel state
        const realGetValue = SettingsStore.getValue;
        vi.spyOn(SettingsStore, "getValue").mockImplementation((name, roomId) => {
            if (name !== "RightPanel.phases") return realGetValue(name, roomId);
            if (roomId === "r1") {
                return {
                    history: [{ phase: RightPanelPhases.MemberList }],
                    isOpen: true,
                };
            }
            if (roomId === "r2") {
                return {
                    history: [{ phase: RightPanelPhases.RoomSummary }],
                    isOpen: true,
                };
            }
            return null;
        });

        await spinUpStores();

        // Run initial render with room 1, and also running lifecycle methods
        const { container, rerender } = render(
            <RightPanel
                room={r1}
                resizeNotifier={resizeNotifier}
                permalinkCreator={new RoomPermalinkCreator(r1, r1.roomId)}
            />,
        );
        // Wait for RPS room 1 updates to fire
        const rpsUpdated = waitForRpsUpdate();
        dis.dispatch({
            action: Action.ViewRoom,
            room_id: "r1",
        });
        await rpsUpdated;
        await waitFor(() => expect(screen.queryByTestId("spinner")).not.toBeInTheDocument());

        // room one will be in the MemberList phase - confirm this is rendered
        expect(container.getElementsByClassName("mx_MemberListView")).toHaveLength(1);

        // wait for RPS room 2 updates to fire, then rerender
        const _rpsUpdated = waitForRpsUpdate();
        dis.dispatch({
            action: Action.ViewRoom,
            room_id: "r2",
        });
        await _rpsUpdated;
        rerender(
            <RightPanel
                room={r2}
                resizeNotifier={resizeNotifier}
                permalinkCreator={new RoomPermalinkCreator(r2, r2.roomId)}
            />,
        );

        // After all that setup, now to the interesting part...
        // We want to verify that as we change to room 2, we should always have
        // the correct right panel state for whichever room we are showing, so we
        // confirm we do not have the MemberList class on the page and that we have
        // the expected room title
        expect(container.getElementsByClassName("mx_MemberListView")).toHaveLength(0);
        expect(screen.getByRole("heading", { name: "r2" })).toBeInTheDocument();
    });

    it("renders the document viewer card, named after the file, for a PDF", async () => {
        const room = mkRoom(cli, "r1");
        cli.getRoom.mockImplementation((roomId) => (roomId === "r1" ? room : null));

        const pdfEvent = new MatrixEvent({
            room_id: "r1",
            sender: "@user:example.org",
            event_id: "$pdf",
            type: EventType.RoomMessage,
            content: {
                body: "spec.pdf",
                msgtype: MsgType.File,
                url: "mxc://example.org/spec",
                info: { mimetype: "application/pdf" },
            },
        });

        await spinUpStores();

        render(
            <RightPanel
                room={room}
                resizeNotifier={resizeNotifier}
                permalinkCreator={new RoomPermalinkCreator(room, room.roomId)}
            />,
        );

        const rpsUpdated = waitForRpsUpdate();
        dis.dispatch({ action: Action.ViewRoom, room_id: "r1" });
        await rpsUpdated;

        RightPanelStore.instance.setCard(
            { phase: RightPanelPhases.DocumentViewer, state: { documentViewer: { event: pdfEvent } } },
            true,
            "r1",
        );

        // The viewer itself is code split, so the card header is what proves the phase was wired up
        // to DocumentViewerCard with the right event.
        await waitFor(() => expect(screen.getByRole("heading", { name: "spec.pdf" })).toBeInTheDocument());
    });

    it("renders the document viewer card, named after the file, for a Markdown file", async () => {
        const room = mkRoom(cli, "r1");
        cli.getRoom.mockImplementation((roomId) => (roomId === "r1" ? room : null));

        const markdownEvent = new MatrixEvent({
            room_id: "r1",
            sender: "@user:example.org",
            event_id: "$markdown",
            type: EventType.RoomMessage,
            content: {
                body: "README.md",
                msgtype: MsgType.File,
                url: "mxc://example.org/readme",
                info: { mimetype: "text/markdown" },
            },
        });

        await spinUpStores();

        render(
            <RightPanel
                room={room}
                resizeNotifier={resizeNotifier}
                permalinkCreator={new RoomPermalinkCreator(room, room.roomId)}
            />,
        );

        const rpsUpdated = waitForRpsUpdate();
        dis.dispatch({ action: Action.ViewRoom, room_id: "r1" });
        await rpsUpdated;

        RightPanelStore.instance.setCard(
            { phase: RightPanelPhases.DocumentViewer, state: { documentViewer: { event: markdownEvent } } },
            true,
            "r1",
        );

        // As above: the header proves the card picked up this event.
        await waitFor(() => expect(screen.getByRole("heading", { name: "README.md" })).toBeInTheDocument());
    });

    it("renders the document viewer for a file that does not come from an event", async () => {
        const room = mkRoom(cli, "r1");
        cli.getRoom.mockImplementation((roomId) => (roomId === "r1" ? room : null));

        await spinUpStores();

        render(
            <RightPanel
                room={room}
                resizeNotifier={resizeNotifier}
                permalinkCreator={new RoomPermalinkCreator(room, room.roomId)}
            />,
        );

        const rpsUpdated = waitForRpsUpdate();
        dis.dispatch({ action: Action.ViewRoom, room_id: "r1" });
        await rpsUpdated;

        RightPanelStore.instance.setCard(
            {
                phase: RightPanelPhases.DocumentViewer,
                state: { documentViewer: { file: { mimetype: "application/pdf", name: "report.pdf", blob: vi.fn() } } },
            },
            true,
            "r1",
        );

        // As above: the header proves the card picked up this file.
        await waitFor(() => expect(screen.getByRole("heading", { name: "report.pdf" })).toBeInTheDocument());
    });

    it("renders a custom view in the document viewer card", async () => {
        const room = mkRoom(cli, "r1");
        cli.getRoom.mockImplementation((roomId) => (roomId === "r1" ? room : null));

        await spinUpStores();

        render(
            <RightPanel
                room={room}
                resizeNotifier={resizeNotifier}
                permalinkCreator={new RoomPermalinkCreator(room, room.roomId)}
            />,
        );

        const rpsUpdated = waitForRpsUpdate();
        dis.dispatch({ action: Action.ViewRoom, room_id: "r1" });
        await rpsUpdated;

        RightPanelStore.instance.setCard(
            {
                phase: RightPanelPhases.DocumentViewer,
                state: { documentViewer: { custom: { title: "Editor", render: () => <p>Editor contents</p> } } },
            },
            true,
            "r1",
        );

        await waitFor(() => expect(screen.getByRole("heading", { name: "Editor" })).toBeInTheDocument());
        expect(screen.getByText("Editor contents")).toBeInTheDocument();
    });
});
