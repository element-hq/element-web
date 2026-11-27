/*
Copyright 2026 Johannes Camp jcamp@gmx.de
Copyright 2026 Keli Fancher

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi, type MockedObject } from "vitest";
import React from "react";
import { render, screen, waitFor } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { type EventTimeline, type EventTimelineSet, type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { getMockClientWithEventEmitter } from "test-utils";

import NavigableImageViewDialog from "./NavigableImageViewDialog";

const { mockImageView } = vi.hoisted(() => ({ mockImageView: vi.fn() }));

// ---- Mock ImageView ----
vi.mock("../elements/ImageView", async () => {
    const { useViewModel } = await import("@element-hq/web-shared-components");
    return {
        default: function MockImageView(props: any) {
            mockImageView(props);
            const { canGoToNext } = useViewModel(props.navigation) as any;
            return (
                <div>
                    <div data-testid="name">{props.name}</div>
                    <div data-testid="src">{props.src}</div>
                    <div data-testid="hasNext">{String(canGoToNext)}</div>

                    <button onClick={() => props.navigation.goToNext()}>next</button>
                </div>
            );
        },
    };
});

// ---- Mock MediaEventHelper ----
vi.mock("../../../utils/MediaEventHelper", () => ({
    MediaEventHelper: class {
        public sourceUrl = { value: Promise.resolve("blob:mock-src") };
        public thumbnailUrl = { value: Promise.resolve(null) };
        public destroy = vi.fn();
    },
}));

// Helper to create minimal MatrixEvent-like image events
function mkImageEvent(id: string, roomId: string, body: string) {
    return {
        getId: () => id,
        getRoomId: () => roomId,
        isRedacted: () => false,
        getType: () => "m.room.message",
        getContent: () => ({ msgtype: "m.image", body }),
        getThread: () => undefined,
        isThreadRoot: false,
    } as any;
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

    function mockTimeline(events: unknown[]): void {
        const timeline = { getEvents: () => events } as unknown as EventTimeline;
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
            expect(screen.getByTestId("hasNext")).toHaveTextContent("true");
        });

        await userEvent.click(screen.getByText("next"));

        expect(await screen.findByTestId("name")).toHaveTextContent("second");
        expect(mockImageView).toHaveBeenLastCalledWith(expect.objectContaining({ mxEvent: ev2 }));
    });
});
