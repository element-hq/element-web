/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { act, render, screen } from "test-utils-rtl";
import { type MatrixClient, Room } from "matrix-js-sdk/src/matrix";

import { clientAndSDKContextRenderOptions, getRoomContext, stubClient, TestSDKContext } from "test-utils";
import TimelineCard from "./TimelineCard";
import { ScopedRoomContextProvider } from "../../../contexts/ScopedRoomContext";
import { RoomPermalinkCreator } from "../../../utils/permalinks/Permalinks";
import ResizeNotifier from "../../../utils/ResizeNotifier";
import dis from "../../../dispatcher/dispatcher";
import { Action } from "../../../dispatcher/actions";
import type { RoomViewStore } from "../../../stores/RoomViewStore";

// TimelinePanel has its own tests. Here it is a stub that records the props TimelineCard passes it.
const { timelinePanelProps, timelinePanelAtEnd } = vi.hoisted(() => ({
    timelinePanelProps: { current: {} as { onScroll?: () => void; onEventsChanged?: () => void } },
    timelinePanelAtEnd: { current: false },
}));
vi.mock("../../structures/TimelinePanel", async () => {
    const { Component } = await import("react");
    return {
        default: class extends Component<typeof timelinePanelProps.current> {
            public isAtEndOfLiveTimeline = (): boolean => timelinePanelAtEnd.current;
            public render(): React.ReactNode {
                timelinePanelProps.current = this.props;
                return null;
            }
        },
    };
});

describe("TimelineCard", () => {
    let client: MatrixClient;
    let room: Room;

    beforeEach(() => {
        client = stubClient();
        room = new Room("!room:example.org", client, client.getSafeUserId());
        timelinePanelAtEnd.current = false;
        vi.spyOn(dis, "dispatch").mockImplementation(() => {});
    });

    const renderCard = async (): Promise<void> => {
        // A permalink was opened, so the initial event is highlighted.
        const roomViewStore = {
            addListener: vi.fn(),
            removeListener: vi.fn(),
            getInitialEventId: () => "$initial",
            isInitialEventHighlighted: () => true,
            getQuotingEvent: () => undefined,
        } as unknown as RoomViewStore;
        render(
            <ScopedRoomContextProvider {...getRoomContext(room, { roomViewStore })}>
                <TimelineCard
                    room={room}
                    onClose={vi.fn()}
                    resizeNotifier={new ResizeNotifier()}
                    permalinkCreator={new RoomPermalinkCreator(room)}
                    timelineSet={room.getUnfilteredTimelineSet()}
                />
            </ScopedRoomContextProvider>,
            clientAndSDKContextRenderOptions(client, new TestSDKContext()),
        );
        // TimelineCard reads the initial event on store updates, so send one.
        const [, onUpdate] = vi.mocked(roomViewStore.addListener).mock.calls[0];
        await act(() => onUpdate());
    };

    it("updates the jump to bottom button when the events change", async () => {
        await renderCard();
        act(() => timelinePanelProps.current.onEventsChanged!());
        expect(screen.getByRole("button", { name: "Scroll to most recent messages" })).toBeInTheDocument();

        timelinePanelAtEnd.current = true;
        act(() => timelinePanelProps.current.onEventsChanged!());
        expect(screen.queryByRole("button", { name: "Scroll to most recent messages" })).not.toBeInTheDocument();
    });

    it("only unhighlights the initial event on scroll, not when the events change", async () => {
        await renderCard();
        act(() => timelinePanelProps.current.onEventsChanged!());
        expect(dis.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ action: Action.ViewRoom }));

        act(() => timelinePanelProps.current.onScroll!());
        expect(dis.dispatch).toHaveBeenCalledWith(
            expect.objectContaining({ action: Action.ViewRoom, event_id: "$initial", highlighted: false }),
        );
    });
});
