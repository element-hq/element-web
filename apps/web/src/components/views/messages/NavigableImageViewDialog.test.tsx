/*
Copyright 2026 Johannes Camp jcamp@gmx.de
Copyright 2026 Keli Fancher

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi, type MockedObject } from "vitest";
import React, { type ComponentProps } from "react";
import { render, screen, waitFor } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import {
    type EventTimeline,
    type EventTimelineSet,
    type MatrixClient,
    type MatrixEvent,
    type Room,
} from "matrix-js-sdk/src/matrix";
import { getMockClientWithEventEmitter } from "test-utils";

import NavigableImageViewDialog from "./NavigableImageViewDialog";
import type ImageView from "../elements/ImageView";

const { mockImageView } = vi.hoisted(() => ({ mockImageView: vi.fn() }));

// Shows what the dialog passes to the lightbox, with a button to step to the next image
vi.mock("../elements/ImageView", async () => {
    const { useViewModel } = await import("@element-hq/web-shared-components");
    return {
        default: function MockImageView(props: ComponentProps<typeof ImageView>) {
            mockImageView(props);
            const { canGoToNext } = useViewModel(props.navigation!);
            return (
                <div>
                    <div data-testid="name">{props.name}</div>
                    <div data-testid="src">{props.src}</div>
                    <div data-testid="canGoToNext">{String(canGoToNext)}</div>

                    <button onClick={() => props.navigation!.goToNext()}>next</button>
                </div>
            );
        },
    };
});

vi.mock("../../../utils/MediaEventHelper", () => ({
    MediaEventHelper: class {
        public sourceUrl = { value: Promise.resolve("blob:mock-src") };
        public thumbnailUrl = { value: Promise.resolve(null) };
        public destroy = vi.fn();
    },
}));

// Minimal MatrixEvent-like image event
function mkImageEvent(id: string, roomId: string, body: string): MatrixEvent {
    return {
        getId: () => id,
        getRoomId: () => roomId,
        isRedacted: () => false,
        getType: () => "m.room.message",
        getContent: () => ({ msgtype: "m.image", body }),
        getThread: () => undefined,
        isThreadRoot: false,
    } as unknown as MatrixEvent;
}

describe("NavigableImageViewDialog", () => {
    const roomId = "!room:server";
    let mockClient: MockedObject<MatrixClient>;

    beforeEach(() => {
        vi.clearAllMocks();
        mockClient = getMockClientWithEventEmitter({
            getRoom: vi.fn(),
            getEventTimeline: vi.fn(),
            paginateEventTimeline: vi.fn(),
        });
    });

    // Only what the view model reads from the room's timeline
    function mockTimeline(events: MatrixEvent[]): void {
        const timeline = {
            getEvents: () => events,
            getPaginationToken: () => null,
            getNeighbouringTimeline: () => null,
        } as unknown as EventTimeline;
        const timelineSet = { getLiveTimeline: () => timeline } as unknown as EventTimelineSet;
        mockClient.getRoom.mockReturnValue({ getUnfilteredTimelineSet: () => timelineSet } as unknown as Room);
        mockClient.getEventTimeline.mockResolvedValue(timeline);
    }

    it("shows the current image of the navigation in the lightbox", async () => {
        const ev1 = mkImageEvent("$img1", roomId, "first");
        const ev2 = mkImageEvent("$img2", roomId, "second");
        mockTimeline([ev1, ev2]);

        render(<NavigableImageViewDialog initialEvent={ev1} initialSrc="blob:initial-src" onFinished={() => {}} />);

        expect(screen.getByTestId("name")).toHaveTextContent("first");
        await waitFor(() => {
            expect(screen.getByTestId("src")).toHaveTextContent("blob:mock-src");
        });
        await waitFor(() => {
            expect(screen.getByTestId("canGoToNext")).toHaveTextContent("true");
        });

        await userEvent.click(screen.getByText("next"));

        expect(await screen.findByTestId("name")).toHaveTextContent("second");
        expect(mockImageView).toHaveBeenLastCalledWith(expect.objectContaining({ mxEvent: ev2 }));
    });
});
