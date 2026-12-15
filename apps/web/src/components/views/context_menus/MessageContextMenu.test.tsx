/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, beforeEach, afterEach, afterAll, vi, type MockInstance } from "vitest";
import { fireEvent, render, type RenderResult, screen, waitFor } from "test-utils-rtl";
import {
    EventStatus,
    MatrixEvent,
    Room,
    PendingEventOrdering,
    type BeaconIdentifier,
    Beacon,
    getBeaconInfoIdentifier,
    EventType,
    FeatureSupport,
    Thread,
    M_POLL_KIND_DISCLOSED,
    EventTimeline,
} from "matrix-js-sdk/src/matrix";
import { PollStartEvent } from "matrix-js-sdk/src/extensible_events_v1/PollStartEvent";
import userEvent from "@testing-library/user-event";
import { makeBeaconEvent, makeBeaconInfoEvent, makeLocationEvent, stubClient } from "test-utils";
import { createMessageEventContent } from "test-utils/events";
import { copyPlainTextToClipboard } from "@element-hq/element-web-shared-utils";

import { MatrixClientPeg } from "../../../MatrixClientPeg";
import { type RoomContextType, TimelineRenderingType } from "../../../contexts/RoomContext";
import { canEditContent } from "../../../utils/EventUtils";
import { getSelectedText } from "../../../utils/strings";
import MessageContextMenu from "./MessageContextMenu";
import dispatcher from "../../../dispatcher/dispatcher";
import SettingsStore from "../../../settings/SettingsStore";
import { ReadPinsEventId } from "../right_panel/types";
import { Action } from "../../../dispatcher/actions";
import { ScopedRoomContextProvider } from "../../../contexts/ScopedRoomContext.tsx";
import { MultiSelectContext, type MultiSelectContextValue } from "../../../contexts/MultiSelectContext";
import { MultiSelectAction } from "../../../models/MultiSelect";

vi.mock("../../../utils/strings", () => ({
    getSelectedText: vi.fn(),
}));
vi.mock("@element-hq/element-web-shared-utils", async () => ({
    ...(await vi.importActual("@element-hq/element-web-shared-utils")),
    copyPlainTextToClipboard: vi.fn(),
}));
vi.mock("../../../utils/EventUtils", async () => ({
    ...(await vi.importActual("../../../utils/EventUtils")),
    canEditContent: vi.fn(),
}));
vi.mock("../../../dispatcher/dispatcher");

const roomId = "roomid";

describe("MessageContextMenu", () => {
    beforeEach(() => {
        stubClient();
    });

    afterEach(() => {
        vi.resetAllMocks();
    });

    it("does show copy link button when supplied a link", () => {
        const eventContent = createMessageEventContent("hello");
        const props = {
            link: "https://google.com/",
        };
        createMenuWithContent(eventContent, props);
        const copyLinkButton = document.querySelector('a[aria-label="Copy link"]');
        expect(copyLinkButton).toHaveAttribute("href", props.link);
    });

    it("does not show copy link button when not supplied a link", () => {
        const eventContent = createMessageEventContent("hello");
        createMenuWithContent(eventContent);
        const copyLinkButton = document.querySelector('a[aria-label="Copy link"]');
        expect(copyLinkButton).toBeFalsy();
    });

    describe("message pinning", () => {
        let room: Room;

        beforeEach(() => {
            room = makeDefaultRoom();

            vi.spyOn(SettingsStore, "getValue").mockReturnValue(true);
            vi.spyOn(
                room.getLiveTimeline().getState(EventTimeline.FORWARDS)!,
                "mayClientSendStateEvent",
            ).mockReturnValue(true);
        });

        afterAll(() => {
            vi.spyOn(SettingsStore, "getValue").mockRestore();
        });

        it("does not show pin option when user does not have rights to pin", () => {
            const eventContent = createMessageEventContent("hello");
            const event = new MatrixEvent({ type: EventType.RoomMessage, content: eventContent });

            // mock permission to disallow adding pinned messages to room
            vi.spyOn(
                room.getLiveTimeline().getState(EventTimeline.FORWARDS)!,
                "mayClientSendStateEvent",
            ).mockReturnValue(false);

            createMenu(event, { rightClick: true }, {}, undefined, room);

            expect(screen.queryByRole("menuitem", { name: "Pin" })).toBeFalsy();
        });

        it("does not show pin option for beacon_info event", () => {
            const deadBeaconEvent = makeBeaconInfoEvent("@alice:server.org", roomId, { isLive: false });

            createMenu(deadBeaconEvent, { rightClick: true }, {}, undefined, room);

            expect(screen.queryByRole("menuitem", { name: "Pin" })).toBeFalsy();
        });

        it("shows pin option when pinning feature is enabled", () => {
            const eventContent = createMessageEventContent("hello");
            const pinnableEvent = new MatrixEvent({
                type: EventType.RoomMessage,
                content: eventContent,
                room_id: roomId,
            });

            createMenu(pinnableEvent, { rightClick: true }, {}, undefined, room);

            expect(screen.getByRole("menuitem", { name: "Pin" })).toBeTruthy();
        });

        it("pins event on pin option click", async () => {
            const onFinished = vi.fn();
            const eventContent = createMessageEventContent("hello");
            const pinnableEvent = new MatrixEvent({
                type: EventType.RoomMessage,
                content: eventContent,
                room_id: roomId,
            });
            pinnableEvent.event.event_id = "!3";
            const client = MatrixClientPeg.safeGet();

            vi.spyOn(room.getLiveTimeline().getState(EventTimeline.FORWARDS)!, "getStateEvents").mockReturnValue({
                // @ts-ignore
                getContent: () => ({ pinned: ["!1", "!2"] }),
            });

            // mock read pins account data
            const pinsAccountData = new MatrixEvent({ content: { event_ids: ["!1", "!2"] } });
            vi.spyOn(room, "getAccountData").mockReturnValue(pinsAccountData);

            createMenu(pinnableEvent, { onFinished, rightClick: true }, {}, undefined, room);

            await userEvent.click(screen.getByRole("menuitem", { name: "Pin" }));

            // added to account data
            await waitFor(() =>
                expect(client.setRoomAccountData).toHaveBeenCalledWith(roomId, ReadPinsEventId, {
                    event_ids: [
                        // from account data
                        "!1",
                        "!2",
                        pinnableEvent.getId(),
                    ],
                }),
            );

            // add to room's pins
            await waitFor(() =>
                expect(client.sendStateEvent).toHaveBeenCalledWith(
                    roomId,
                    EventType.RoomPinnedEvents,
                    {
                        pinned: ["!1", "!2", pinnableEvent.getId()],
                    },
                    "",
                ),
            );

            expect(onFinished).toHaveBeenCalled();
        });

        it("unpins event on pin option click when event is pinned", async () => {
            const eventContent = createMessageEventContent("hello");
            const pinnableEvent = new MatrixEvent({
                type: EventType.RoomMessage,
                content: eventContent,
                room_id: roomId,
            });
            pinnableEvent.event.event_id = "!3";
            const client = MatrixClientPeg.safeGet();

            // make the event already pinned in the room
            const pinEvent = new MatrixEvent({
                type: EventType.RoomPinnedEvents,
                room_id: roomId,
                state_key: "",
                content: { pinned: [pinnableEvent.getId(), "!another-event"] },
            });
            room.getLiveTimeline().getState(EventTimeline.FORWARDS)!.setStateEvents([pinEvent]);

            // mock read pins account data
            const pinsAccountData = new MatrixEvent({ content: { event_ids: ["!1", "!2"] } });
            vi.spyOn(room, "getAccountData").mockReturnValue(pinsAccountData);

            createMenu(pinnableEvent, { rightClick: true }, {}, undefined, room);

            await userEvent.click(screen.getByRole("menuitem", { name: "Unpin" }));

            expect(client.setRoomAccountData).not.toHaveBeenCalled();

            // add to room's pins
            expect(client.sendStateEvent).toHaveBeenCalledWith(
                roomId,
                EventType.RoomPinnedEvents,
                // pinnableEvent's id removed, other pins intact
                { pinned: ["!another-event"] },
                "",
            );
        });
    });

    describe("message forwarding", () => {
        it("allows forwarding a room message", () => {
            const eventContent = createMessageEventContent("hello");
            createMenuWithContent(eventContent);
            expect(document.querySelector('li[aria-label="Forward"]')).toBeTruthy();
        });

        it("does not allow forwarding a poll", () => {
            const eventContent = PollStartEvent.from("why?", ["42"], M_POLL_KIND_DISCLOSED);
            createMenuWithContent(eventContent);
            expect(document.querySelector('li[aria-label="Forward"]')).toBeFalsy();
        });

        describe("in a timeline that can select messages", () => {
            let multiSelect: MultiSelectContextValue;

            beforeEach(() => {
                multiSelect = {
                    instance: null,
                    startSelection: vi.fn(),
                };
            });

            const clickForward = (mxEvent: MatrixEvent, timelineRenderingType: TimelineRenderingType): void => {
                createMenu(mxEvent, {}, { timelineRenderingType }, undefined, undefined, multiSelect);
                fireEvent.click(screen.getByRole("menuitem", { name: "Forward" }));
            };

            it.each([TimelineRenderingType.Room, TimelineRenderingType.Thread])(
                "starts selecting with the message in the %s timeline",
                (timelineRenderingType) => {
                    const mxEvent = new MatrixEvent({
                        type: EventType.RoomMessage,
                        content: createMessageEventContent("hello"),
                    });

                    clickForward(mxEvent, timelineRenderingType);

                    expect(multiSelect.startSelection).toHaveBeenCalledWith(mxEvent, MultiSelectAction.Forward);
                    expect(dispatcher.dispatch).not.toHaveBeenCalledWith(
                        expect.objectContaining({ action: Action.OpenForwardDialog }),
                    );
                },
            );

            it("opens the forward dialog in search results", () => {
                const mxEvent = new MatrixEvent({
                    type: EventType.RoomMessage,
                    content: createMessageEventContent("hello"),
                });

                clickForward(mxEvent, TimelineRenderingType.Search);

                expect(multiSelect.startSelection).not.toHaveBeenCalled();
                expect(dispatcher.dispatch).toHaveBeenCalledWith(
                    expect.objectContaining({ action: Action.OpenForwardDialog, event: mxEvent }),
                );
            });

            it("opens the forward dialog for a message that can't be selected", () => {
                const sticker = new MatrixEvent({
                    type: EventType.Sticker,
                    content: { body: "sticker", url: "mxc://server/sticker", info: {} },
                });

                clickForward(sticker, TimelineRenderingType.Room);

                expect(multiSelect.startSelection).not.toHaveBeenCalled();
                expect(dispatcher.dispatch).toHaveBeenCalledWith(
                    expect.objectContaining({ action: Action.OpenForwardDialog, event: sticker }),
                );
            });
        });

        it("opens the forward dialog outside a timeline that can select messages", () => {
            const mxEvent = new MatrixEvent({ type: EventType.RoomMessage, content: createMessageEventContent("hi") });
            createMenu(mxEvent, {}, { timelineRenderingType: TimelineRenderingType.Room });

            fireEvent.click(screen.getByRole("menuitem", { name: "Forward" }));

            expect(dispatcher.dispatch).toHaveBeenCalledWith(
                expect.objectContaining({ action: Action.OpenForwardDialog, event: mxEvent }),
            );
        });

        describe("forwarding beacons", () => {
            const aliceId = "@alice:server.org";

            it("does not allow forwarding a beacon that is not live", () => {
                const deadBeaconEvent = makeBeaconInfoEvent(aliceId, roomId, { isLive: false });
                const beacon = new Beacon(deadBeaconEvent);
                const beacons = new Map<BeaconIdentifier, Beacon>();
                beacons.set(getBeaconInfoIdentifier(deadBeaconEvent), beacon);
                createMenu(deadBeaconEvent, {}, {}, beacons);
                expect(document.querySelector('li[aria-label="Forward"]')).toBeFalsy();
            });

            it("does not allow forwarding a beacon that is not live but has a latestLocation", () => {
                const deadBeaconEvent = makeBeaconInfoEvent(aliceId, roomId, { isLive: false });
                const beaconLocation = makeBeaconEvent(aliceId, {
                    beaconInfoId: deadBeaconEvent.getId(),
                    geoUri: "geo:51,41",
                });
                const beacon = new Beacon(deadBeaconEvent);
                // @ts-ignore illegally set private prop
                beacon._latestLocationEvent = beaconLocation;
                const beacons = new Map<BeaconIdentifier, Beacon>();
                beacons.set(getBeaconInfoIdentifier(deadBeaconEvent), beacon);
                createMenu(deadBeaconEvent, {}, {}, beacons);
                expect(document.querySelector('li[aria-label="Forward"]')).toBeFalsy();
            });

            it("does not allow forwarding a live beacon that does not have a latestLocation", () => {
                const beaconEvent = makeBeaconInfoEvent(aliceId, roomId, { isLive: true });

                const beacon = new Beacon(beaconEvent);
                const beacons = new Map<BeaconIdentifier, Beacon>();
                beacons.set(getBeaconInfoIdentifier(beaconEvent), beacon);
                createMenu(beaconEvent, {}, {}, beacons);
                expect(document.querySelector('li[aria-label="Forward"]')).toBeFalsy();
            });

            it("allows forwarding a live beacon that has a location", () => {
                const liveBeaconEvent = makeBeaconInfoEvent(aliceId, roomId, { isLive: true });
                const beaconLocation = makeBeaconEvent(aliceId, {
                    beaconInfoId: liveBeaconEvent.getId(),
                    geoUri: "geo:51,41",
                });
                const beacon = new Beacon(liveBeaconEvent);
                // @ts-ignore illegally set private prop
                beacon._latestLocationEvent = beaconLocation;
                const beacons = new Map<BeaconIdentifier, Beacon>();
                beacons.set(getBeaconInfoIdentifier(liveBeaconEvent), beacon);
                createMenu(liveBeaconEvent, {}, {}, beacons);
                expect(document.querySelector('li[aria-label="Forward"]')).toBeTruthy();
            });

            it("opens forward dialog with correct event", () => {
                const dispatchSpy = vi.spyOn(dispatcher, "dispatch");
                const liveBeaconEvent = makeBeaconInfoEvent(aliceId, roomId, { isLive: true });
                const beaconLocation = makeBeaconEvent(aliceId, {
                    beaconInfoId: liveBeaconEvent.getId(),
                    geoUri: "geo:51,41",
                });
                const beacon = new Beacon(liveBeaconEvent);
                // @ts-ignore illegally set private prop
                beacon._latestLocationEvent = beaconLocation;
                const beacons = new Map<BeaconIdentifier, Beacon>();
                beacons.set(getBeaconInfoIdentifier(liveBeaconEvent), beacon);
                createMenu(liveBeaconEvent, {}, {}, beacons);

                fireEvent.click(document.querySelector('li[aria-label="Forward"]')!);

                // called with forwardableEvent, not beaconInfo event
                expect(dispatchSpy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        event: beaconLocation,
                    }),
                );
            });
        });
    });

    describe("open as map link", () => {
        it("does not allow opening a plain message in open street maps", () => {
            const eventContent = createMessageEventContent("hello");
            createMenuWithContent(eventContent);
            expect(document.querySelector('a[aria-label="Open in OpenStreetMap"]')).toBeFalsy();
        });

        it("does not allow opening a beacon that does not have a shareable location event", () => {
            const deadBeaconEvent = makeBeaconInfoEvent("@alice", roomId, { isLive: false });
            const beacon = new Beacon(deadBeaconEvent);
            const beacons = new Map<BeaconIdentifier, Beacon>();
            beacons.set(getBeaconInfoIdentifier(deadBeaconEvent), beacon);
            createMenu(deadBeaconEvent, {}, {}, beacons);
            expect(document.querySelector('a[aria-label="Open in OpenStreetMap"]')).toBeFalsy();
        });

        it("allows opening a location event in open street map", () => {
            const locationEvent = makeLocationEvent("geo:50,50");
            createMenu(locationEvent);
            // exists with a href with the lat/lon from the location event
            expect(document.querySelector('a[aria-label="Open in OpenStreetMap"]')).toHaveAttribute(
                "href",
                "https://www.openstreetmap.org/?mlat=50&mlon=50#map=16/50/50",
            );
        });

        it("allows opening a beacon that has a shareable location event", () => {
            const liveBeaconEvent = makeBeaconInfoEvent("@alice", roomId, { isLive: true });
            const beaconLocation = makeBeaconEvent("@alice", {
                beaconInfoId: liveBeaconEvent.getId(),
                geoUri: "geo:51,41",
            });
            const beacon = new Beacon(liveBeaconEvent);
            // @ts-ignore illegally set private prop
            beacon._latestLocationEvent = beaconLocation;
            const beacons = new Map<BeaconIdentifier, Beacon>();
            beacons.set(getBeaconInfoIdentifier(liveBeaconEvent), beacon);
            createMenu(liveBeaconEvent, {}, {}, beacons);
            // exists with a href with the lat/lon from the location event
            expect(document.querySelector('a[aria-label="Open in OpenStreetMap"]')).toHaveAttribute(
                "href",
                "https://www.openstreetmap.org/?mlat=51&mlon=41#map=16/51/41",
            );
        });
    });

    describe("quote button", () => {
        beforeEach(() => {
            vi.clearAllMocks();
        });

        it("shows quote button when selection is inside one MTextBody and getSelectedText returns text", () => {
            vi.mocked(getSelectedText).mockReturnValue("quoted text");
            const isSelectionWithinSingleTextBody = vi
                .spyOn(MessageContextMenu.prototype as any, "isSelectionWithinSingleTextBody")
                .mockReturnValue(true);

            createRightClickMenuWithContent(createMessageEventContent("hello"));
            const quoteButton = document.querySelector('li[aria-label="Quote"]');
            expect(quoteButton).toBeTruthy();

            isSelectionWithinSingleTextBody.mockRestore();
        });

        it("does not show quote button when getSelectedText returns empty", () => {
            vi.mocked(getSelectedText).mockReturnValue("");
            const isSelectionWithinSingleTextBody = vi
                .spyOn(MessageContextMenu.prototype as any, "isSelectionWithinSingleTextBody")
                .mockReturnValue(true);

            createRightClickMenuWithContent(createMessageEventContent("hello"));
            const quoteButton = document.querySelector('li[aria-label="Quote"]');
            expect(quoteButton).toBeFalsy();

            isSelectionWithinSingleTextBody.mockRestore();
        });

        it("does not show quote button when selection is not inside one MTextBody", () => {
            vi.mocked(getSelectedText).mockReturnValue("quoted text");
            const isSelectionWithinSingleTextBody = vi
                .spyOn(MessageContextMenu.prototype as any, "isSelectionWithinSingleTextBody")
                .mockReturnValue(false);

            createRightClickMenuWithContent(createMessageEventContent("hello"));
            const quoteButton = document.querySelector('li[aria-label="Quote"]');
            expect(quoteButton).toBeFalsy();

            isSelectionWithinSingleTextBody.mockRestore();
        });

        it("dispatches ComposerInsert with quoted text when quote button is clicked", () => {
            vi.mocked(getSelectedText).mockReturnValue("line1\nline2");
            const dispatchSpy = vi.spyOn(dispatcher, "dispatch");
            const isSelectionWithinSingleTextBody = vi
                .spyOn(MessageContextMenu.prototype as any, "isSelectionWithinSingleTextBody")
                .mockReturnValue(true);

            createRightClickMenuWithContent(createMessageEventContent("hello"));
            const quoteButton = document.querySelector('li[aria-label="Quote"]')!;
            fireEvent.mouseDown(quoteButton);

            expect(dispatchSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: Action.ComposerInsert,
                    text: "\n> line1\n> line2\n\n ",
                }),
            );

            isSelectionWithinSingleTextBody.mockRestore();
        });

        it("does not show quote button when getSelectedText returns only whitespace", () => {
            vi.mocked(getSelectedText).mockReturnValue("   \n\t  "); // whitespace only
            const isSelectionWithinSingleTextBody = vi
                .spyOn(MessageContextMenu.prototype as any, "isSelectionWithinSingleTextBody")
                .mockReturnValue(true);

            createRightClickMenuWithContent(createMessageEventContent("hello"));
            const quoteButton = document.querySelector('li[aria-label="Quote"]');
            expect(quoteButton).toBeFalsy();

            isSelectionWithinSingleTextBody.mockRestore();
        });
    });

    describe("isSelectionWithinSingleTextBody", () => {
        let mockGetSelection: MockInstance;
        let contextMenuInstance: MessageContextMenu;

        beforeEach(() => {
            vi.clearAllMocks();

            mockGetSelection = vi.spyOn(window, "getSelection");

            const eventContent = createMessageEventContent("hello");
            const mxEvent = new MatrixEvent({ type: EventType.RoomMessage, content: eventContent });

            contextMenuInstance = new MessageContextMenu({
                mxEvent,
                onFinished: vi.fn(),
                rightClick: true,
            } as any);
        });

        afterEach(() => {
            mockGetSelection.mockRestore();
        });

        it("returns false when there is no selection", () => {
            mockGetSelection.mockReturnValue(null);

            const result = (contextMenuInstance as any).isSelectionWithinSingleTextBody();
            expect(result).toBe(false);
        });

        it("returns false when selection has no ranges", () => {
            mockGetSelection.mockReturnValue({
                rangeCount: 0,
                getRangeAt: vi.fn(),
            } as any);

            const result = (contextMenuInstance as any).isSelectionWithinSingleTextBody();
            expect(result).toBe(false);
        });

        it("returns true when selection is within a single mx_MTextBody element", () => {
            // Create a mock MTextBody element
            const textBodyElement = document.createElement("div");
            textBodyElement.classList.add("mx_MTextBody");

            // Create mock text nodes within the MTextBody
            const startTextNode = document.createTextNode("start");
            const endTextNode = document.createTextNode("end");
            textBodyElement.appendChild(startTextNode);
            textBodyElement.appendChild(endTextNode);

            // Create a mock range with the text nodes
            const mockRange = {
                startContainer: startTextNode,
                endContainer: endTextNode,
            } as unknown as Range;

            mockGetSelection.mockReturnValue({
                rangeCount: 1,
                getRangeAt: vi.fn().mockReturnValue(mockRange),
            } as any);

            const result = (contextMenuInstance as any).isSelectionWithinSingleTextBody();
            expect(result).toBe(true);
        });

        it("returns false when selection spans multiple mx_MTextBody elements", () => {
            // Create two different MTextBody elements
            const textBody1 = document.createElement("div");
            textBody1.classList.add("mx_MTextBody");
            const textBody2 = document.createElement("div");
            textBody2.classList.add("mx_MTextBody");

            const startTextNode = document.createTextNode("start");
            const endTextNode = document.createTextNode("end");
            textBody1.appendChild(startTextNode);
            textBody2.appendChild(endTextNode);

            // Create a mock range spanning different MTextBody elements
            const mockRange = {
                startContainer: startTextNode,
                endContainer: endTextNode,
            } as unknown as Range;

            mockGetSelection.mockReturnValue({
                rangeCount: 1,
                getRangeAt: vi.fn().mockReturnValue(mockRange),
            } as any);

            const result = (contextMenuInstance as any).isSelectionWithinSingleTextBody();
            expect(result).toBe(false);
        });

        it("returns false when selection is outside any mx_MTextBody element", () => {
            // Create regular div elements without mx_MTextBody class
            const regularDiv1 = document.createElement("div");
            const regularDiv2 = document.createElement("div");

            const startTextNode = document.createTextNode("start");
            const endTextNode = document.createTextNode("end");
            regularDiv1.appendChild(startTextNode);
            regularDiv2.appendChild(endTextNode);

            // Create a mock range outside MTextBody elements
            const mockRange = {
                startContainer: startTextNode,
                endContainer: endTextNode,
            } as unknown as Range;

            mockGetSelection.mockReturnValue({
                rangeCount: 1,
                getRangeAt: vi.fn().mockReturnValue(mockRange),
            } as any);

            const result = (contextMenuInstance as any).isSelectionWithinSingleTextBody();
            expect(result).toBe(false);
        });

        it("returns true when start and end are the same mx_MTextBody element", () => {
            const textBodyElement = document.createElement("div");
            textBodyElement.classList.add("mx_MTextBody");

            const textNode = document.createTextNode("same text");
            textBodyElement.appendChild(textNode);

            // Create a mock range within the same MTextBody element
            const mockRange = {
                startContainer: textNode,
                endContainer: textNode,
            } as unknown as Range;

            mockGetSelection.mockReturnValue({
                rangeCount: 1,
                getRangeAt: vi.fn().mockReturnValue(mockRange),
            } as any);

            const result = (contextMenuInstance as any).isSelectionWithinSingleTextBody();
            expect(result).toBe(true);
        });
    });

    describe("right click", () => {
        it("copy button does work as expected", () => {
            const text = "hello";
            const eventContent = createMessageEventContent(text);
            vi.mocked(getSelectedText).mockReturnValue(text);

            createRightClickMenuWithContent(eventContent);
            const copyButton = document.querySelector('li[aria-label="Copy"]')!;
            fireEvent.mouseDown(copyButton);
            expect(copyPlainTextToClipboard).toHaveBeenCalledWith(text);
        });

        it("copy button is not shown when there is nothing to copy", () => {
            const text = "hello";
            const eventContent = createMessageEventContent(text);
            vi.mocked(getSelectedText).mockReturnValue("");

            createRightClickMenuWithContent(eventContent);
            const copyButton = document.querySelector('li[aria-label="Copy"]');
            expect(copyButton).toBeFalsy();
        });

        it("shows edit button when we can edit", () => {
            const eventContent = createMessageEventContent("hello");
            vi.mocked(canEditContent).mockReturnValue(true);

            createRightClickMenuWithContent(eventContent);
            const editButton = document.querySelector('li[aria-label="Edit"]');
            expect(editButton).toBeTruthy();
        });

        it("does not show edit button when we cannot edit", () => {
            const eventContent = createMessageEventContent("hello");
            vi.mocked(canEditContent).mockReturnValue(false);

            createRightClickMenuWithContent(eventContent);
            const editButton = document.querySelector('li[aria-label="Edit"]');
            expect(editButton).toBeFalsy();
        });

        it("shows reply button when we can reply", () => {
            const eventContent = createMessageEventContent("hello");
            const context = {
                canSendMessages: true,
            };

            createRightClickMenuWithContent(eventContent, context);
            const replyButton = document.querySelector('li[aria-label="Reply"]');
            expect(replyButton).toBeTruthy();
        });

        it("does not show reply button when we cannot reply", () => {
            const eventContent = createMessageEventContent("hello");
            const context = {
                canSendMessages: true,
            };
            const unsentMessage = new MatrixEvent({ type: EventType.RoomMessage, content: eventContent });
            // queued messages are not actionable
            unsentMessage.setStatus(EventStatus.QUEUED);

            createMenu(unsentMessage, {}, context);
            const replyButton = document.querySelector('li[aria-label="Reply"]');
            expect(replyButton).toBeFalsy();
        });

        it("shows react button when we can react", () => {
            const eventContent = createMessageEventContent("hello");
            const context = {
                canReact: true,
            };

            createRightClickMenuWithContent(eventContent, context);
            const reactButton = document.querySelector('li[aria-label="React"]');
            expect(reactButton).toBeTruthy();
        });

        it("does not show react button when we cannot react", () => {
            const eventContent = createMessageEventContent("hello");
            const context = {
                canReact: false,
            };

            createRightClickMenuWithContent(eventContent, context);
            const reactButton = document.querySelector('li[aria-label="React"]');
            expect(reactButton).toBeFalsy();
        });

        it("shows view in room button when the event is a thread root", () => {
            const eventContent = createMessageEventContent("hello");
            const mxEvent = new MatrixEvent({ type: EventType.RoomMessage, content: eventContent });
            mxEvent.getThread = () =>
                ({
                    rootEvent: mxEvent,
                }) as Thread;
            const props = {
                rightClick: true,
            };
            const context = {
                timelineRenderingType: TimelineRenderingType.Thread,
            };

            createMenu(mxEvent, props, context);
            const reactButton = document.querySelector('li[aria-label="View in room"]');
            expect(reactButton).toBeTruthy();
        });

        it("does not show view in room button when the event is not a thread root", () => {
            const eventContent = createMessageEventContent("hello");

            createRightClickMenuWithContent(eventContent);
            const reactButton = document.querySelector('li[aria-label="View in room"]');
            expect(reactButton).toBeFalsy();
        });

        it("creates a new thread on reply in thread click", () => {
            const eventContent = createMessageEventContent("hello");
            const mxEvent = new MatrixEvent({ type: EventType.RoomMessage, content: eventContent });

            Thread.hasServerSideSupport = FeatureSupport.Stable;
            const context = {
                canSendMessages: true,
            };
            vi.spyOn(SettingsStore, "getValue").mockReturnValue(true);

            createRightClickMenu(mxEvent, context);

            const replyInThreadButton = document.querySelector('li[aria-label="Reply in thread"]')!;
            fireEvent.click(replyInThreadButton);

            expect(dispatcher.dispatch).toHaveBeenCalledWith({
                action: Action.ShowThread,
                rootEvent: mxEvent,
                push: false,
            });
        });
    });
});

function createRightClickMenuWithContent(eventContent: object, context?: Partial<RoomContextType>): RenderResult {
    return createMenuWithContent(eventContent, { rightClick: true }, context);
}

function createRightClickMenu(mxEvent: MatrixEvent, context?: Partial<RoomContextType>): RenderResult {
    return createMenu(mxEvent, { rightClick: true }, context);
}

function createMenuWithContent(
    eventContent: object,
    props?: Partial<MessageContextMenu["props"]>,
    context?: Partial<RoomContextType>,
): RenderResult {
    // XXX: We probably shouldn't be assuming all events are going to be message events, but considering this
    // test is for the Message context menu, it's a fairly safe assumption.
    const mxEvent = new MatrixEvent({ type: EventType.RoomMessage, content: eventContent });
    return createMenu(mxEvent, props, context);
}

function makeDefaultRoom(): Room {
    return new Room(roomId, MatrixClientPeg.safeGet(), "@user:example.com", {
        pendingEventOrdering: PendingEventOrdering.Detached,
    });
}

function createMenu(
    mxEvent: MatrixEvent,
    props?: Partial<MessageContextMenu["props"]>,
    context: Partial<RoomContextType> = {},
    beacons: Map<BeaconIdentifier, Beacon> = new Map(),
    room: Room = makeDefaultRoom(),
    multiSelect: MultiSelectContextValue | null = null,
): RenderResult {
    const client = MatrixClientPeg.safeGet();

    // @ts-ignore illegally set private prop
    room.currentState.beacons = beacons;

    // The base case is that we have received the remote echo and have an eventId. No sending status.
    mxEvent.setStatus(null);

    client.getUserId = vi.fn().mockReturnValue("@user:example.com");
    client.getRoom = vi.fn().mockReturnValue(room);

    return render(
        <MultiSelectContext.Provider value={multiSelect}>
            <ScopedRoomContextProvider {...(context as RoomContextType)}>
                <MessageContextMenu mxEvent={mxEvent} onFinished={vi.fn()} {...props} />
            </ScopedRoomContextProvider>
        </MultiSelectContext.Provider>,
    );
}
