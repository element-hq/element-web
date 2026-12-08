/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach, type Mock, type MockedObject } from "vitest";
import React, { createRef, useImperativeHandle, type RefObject } from "react";
import {
    EventTimeline,
    EventType,
    type IEvent,
    JoinRule,
    type MatrixClient,
    MatrixError,
    MatrixEvent,
    RelationType,
    Room,
    RoomEvent,
    RoomMember,
    RoomStateEvent,
    SearchResult,
    type Thread,
    User,
} from "matrix-js-sdk/src/matrix";
import { type CryptoApi, CryptoEvent, UserVerificationStatus } from "matrix-js-sdk/src/crypto-api";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { act, cleanup, fireEvent, render, type RenderResult, screen, waitFor, findByRole } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import {
    createTestClient,
    emitPromise,
    filterConsole,
    flushPromises,
    mkEvent,
    mkMessage,
    mkRoomMemberJoinEvent,
    mkThirdPartyInviteEvent,
    mockPlatformPeg,
    setupAsyncStoreWithClient,
    stubClient,
    TestSDKContext,
    unmockPlatformPeg,
    untilDispatch,
} from "test-utils";

import { MatrixClientPeg } from "../../MatrixClientPeg";
import { Action } from "../../dispatcher/actions";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { type ViewRoomPayload } from "../../dispatcher/payloads/ViewRoomPayload";
import { RoomView } from "./RoomView";
import SettingsStore from "../../settings/SettingsStore";
import { SettingLevel } from "../../settings/SettingLevel";
import DMRoomMap from "../../utils/DMRoomMap";
import { NotificationState } from "../../stores/notifications/NotificationState";
import { RightPanelPhases } from "../../stores/right-panel/RightPanelStorePhases";
import { type LocalRoom, LocalRoomState } from "../../models/LocalRoom";
import { DirectoryMember } from "../../utils/direct-messages";
import { createDmLocalRoom } from "../../utils/dm/createDmLocalRoom";
import { UPDATE_EVENT } from "../../stores/AsyncStore";
import { SDKContext } from "../../contexts/SDKContext";
import { SDKContextClass } from "../../contexts/SDKContextClass";
import { RoomNotificationStateStore } from "../../stores/notifications/RoomNotificationStateStore";
import WidgetUtils from "../../utils/WidgetUtils";
import { WidgetType } from "../../widgets/WidgetType";
import WidgetStore from "../../stores/WidgetStore";
import { type ViewRoomErrorPayload } from "../../dispatcher/payloads/ViewRoomErrorPayload";
import { SearchScope } from "../../Searching";
import { MEGOLM_ENCRYPTION_ALGORITHM } from "../../utils/crypto";
import MatrixClientContext from "../../contexts/MatrixClientContext";
import { type ViewUserPayload } from "../../dispatcher/payloads/ViewUserPayload.ts";
import { CallStore } from "../../stores/CallStore.ts";
import MediaDeviceHandler, { MediaDeviceKindEnum } from "../../MediaDeviceHandler.ts";
import Modal, { type ComponentProps } from "../../Modal.tsx";
import ErrorDialog from "../views/dialogs/ErrorDialog.tsx";
import * as pinnedEventHooks from "../../hooks/usePinnedEvents";
import * as EventUtils from "../../utils/EventUtils";
import { TimelineRenderingType } from "../../contexts/RoomContext";
import { ModuleApi } from "../../modules/Api";
import MatrixClientBackedController from "../../settings/controllers/MatrixClientBackedController.ts";
import { type ComposerInsertPayload, ComposerType } from "../../dispatcher/payloads/ComposerInsertPayload.ts";

// Used by group calls
vi.spyOn(MediaDeviceHandler, "getDevices").mockResolvedValue({
    [MediaDeviceKindEnum.AudioInput]: [],
    [MediaDeviceKindEnum.VideoInput]: [],
    [MediaDeviceKindEnum.AudioOutput]: [],
});

// The new timeline panel has its own tests. Here it is a stub that records the props RoomView
// passes it and exposes a handle recording what RoomView asks of it. Only rendered with
// feature_new_timeline on, which only the last describe in this file turns on.
const { newTimelinePanelHandle, newTimelinePanelProps } = vi.hoisted(() => ({
    newTimelinePanelHandle: {
        handleScrollKey: vi.fn(),
        jumpToLiveTimeline: vi.fn(),
        jumpToReadMarker: vi.fn(),
        forgetReadMarker: vi.fn(),
    },
    /** The props the stub was last rendered with. */
    newTimelinePanelProps: { current: {} as Record<string, any> },
}));
vi.mock("./NewTimelinePanel", () => ({
    NewTimelinePanel: (props: { ref?: React.Ref<unknown> }) => {
        newTimelinePanelProps.current = props;
        useImperativeHandle(props.ref, () => newTimelinePanelHandle, []);
        return <div data-testid="new-timeline-stub" />;
    },
}));

describe("RoomView", () => {
    let cli: MockedObject<MatrixClient>;
    let room: Room;
    let rooms: Map<string, Room>;
    let stores: TestSDKContext;
    let crypto: CryptoApi;
    const globalContext = SDKContextClass.instance;

    // mute some noise
    filterConsole("RVS update", "does not have an m.room.create event", "Current version: 1", "Version capability");

    beforeEach(() => {
        mockPlatformPeg({ reload: () => {} });
        cli = vi.mocked(stubClient());
        MatrixClientBackedController.matrixClient = cli;

        const roomName = (expect.getState().currentTestName ?? "").replace(/[^a-zA-Z0-9]/g, "").toLowerCase();

        room = new Room(`!${roomName}:example.org`, cli, "@alice:example.org");
        vi.spyOn(room, "findPredecessor");
        room.getPendingEvents = () => [];
        rooms = new Map();
        rooms.set(room.roomId, room);
        cli.getRoom.mockImplementation((roomId: string | undefined) => rooms.get(roomId || "") || null);
        cli.getRooms.mockImplementation(() => [...rooms.values()]);
        // Re-emit certain events on the mocked client
        room.on(RoomEvent.Timeline, (...args) => cli.emit(RoomEvent.Timeline, ...args));
        room.on(RoomEvent.TimelineReset, (...args) => cli.emit(RoomEvent.TimelineReset, ...args));

        DMRoomMap.makeShared(cli);
        stores = new TestSDKContext();
        // Stores which use the global context, such as RightPanelStore, would otherwise give it its own
        // room view store, which reacts to every room this file views and is never torn down
        // @ts-ignore the global context is read-only
        SDKContextClass.instance = stores;
        stores._client = cli;
        stores.rightPanelStore.useUnitTestClient(cli);

        crypto = cli.getCrypto()!;
        vi.spyOn(cli, "getCrypto").mockReturnValue(undefined);
    });

    afterEach(() => {
        // @ts-ignore the global context is read-only
        SDKContextClass.instance = globalContext;
        RoomNotificationStateStore.instance.clearRoomStates();
        unmockPlatformPeg();
        vi.clearAllMocks();

        // Can't vi.restoreAllMocks() because some tests will break
        vi.spyOn(pinnedEventHooks, "usePinnedEvents").mockRestore();
        vi.spyOn(pinnedEventHooks, "useSortedFetchedPinnedEvents").mockRestore();
        vi.spyOn(EventUtils, "fetchInitialEvent").mockRestore();

        cleanup();
    });

    const mountRoomView = async (
        ref?: RefObject<RoomView | null>,
        props?: Partial<ComponentProps<typeof RoomView>>,
    ): Promise<RenderResult> => {
        if (stores.roomViewStore.getRoomId() !== room.roomId) {
            const switchedRoom = new Promise<void>((resolve) => {
                const subFn = () => {
                    if (stores.roomViewStore.getRoomId()) {
                        stores.roomViewStore.off(UPDATE_EVENT, subFn);
                        resolve();
                    }
                };
                stores.roomViewStore.on(UPDATE_EVENT, subFn);
            });

            act(() =>
                defaultDispatcher.dispatch<ViewRoomPayload>({
                    action: Action.ViewRoom,
                    room_id: room.roomId,
                    metricsTrigger: undefined,
                }),
            );

            await switchedRoom;
        }

        const roomView = render(
            <RoomView
                // threepidInvite should be optional on RoomView props
                // it is treated as optional in RoomView
                threepidInvite={undefined as any}
                forceTimeline={false}
                ref={ref}
                {...props}
            />,
            {
                wrapper: ({ children }) => (
                    <MatrixClientContext.Provider value={cli}>
                        <SDKContext.Provider value={stores}>{children}</SDKContext.Provider>
                    </MatrixClientContext.Provider>
                ),
            },
        );
        await flushPromises();
        return roomView;
    };

    const renderRoomView = async (switchRoom = true): Promise<ReturnType<typeof render>> => {
        if (switchRoom && stores.roomViewStore.getRoomId() !== room.roomId) {
            const switchedRoom = new Promise<void>((resolve) => {
                const subFn = () => {
                    if (stores.roomViewStore.getRoomId()) {
                        stores.roomViewStore.off(UPDATE_EVENT, subFn);
                        resolve();
                    }
                };
                stores.roomViewStore.on(UPDATE_EVENT, subFn);
            });

            defaultDispatcher.dispatch<ViewRoomPayload>({
                action: Action.ViewRoom,
                room_id: room.roomId,
                metricsTrigger: undefined,
            });

            await switchedRoom;
        }

        const roomView = render(
            <MatrixClientContext.Provider value={cli}>
                <SDKContext.Provider value={stores}>
                    <RoomView
                        // threepidInvite should be optional on RoomView props
                        // it is treated as optional in RoomView
                        threepidInvite={undefined}
                        forceTimeline={false}
                        onRegistered={vi.fn()}
                    />
                </SDKContext.Provider>
            </MatrixClientContext.Provider>,
        );
        await flushPromises();
        return roomView;
    };
    const getRoomViewInstance = async (): Promise<RoomView> => {
        const ref = createRef<RoomView>();
        await mountRoomView(ref);
        return ref.current!;
    };

    it("gets a room view store from MultiRoomViewStore when given a room ID", async () => {
        stores.multiRoomViewStore.getRoomViewStoreForRoom = vi.fn().mockReturnValue(stores.roomViewStore);

        const ref = createRef<RoomView>();
        render(
            <MatrixClientContext.Provider value={cli}>
                <SDKContext.Provider value={stores}>
                    <RoomView
                        threepidInvite={undefined as any}
                        forceTimeline={false}
                        ref={ref}
                        roomId="!room:example.dummy"
                    />
                </SDKContext.Provider>
            </MatrixClientContext.Provider>,
        );

        expect(stores.multiRoomViewStore.getRoomViewStoreForRoom).toHaveBeenCalledWith("!room:example.dummy");
    });

    it("should show member list right panel phase on Action.ViewUser without `payload.member`", async () => {
        const spy = vi.spyOn(stores.rightPanelStore, "showOrHidePhase");
        await renderRoomView(false);

        defaultDispatcher.dispatch<ViewUserPayload>(
            {
                action: Action.ViewUser,
                member: undefined,
            },
            true,
        );

        expect(spy).toHaveBeenCalledWith(RightPanelPhases.MemberList);
    });

    it("when there is no room predecessor, getHiddenHighlightCount should return 0", async () => {
        const instance = await getRoomViewInstance();
        expect(instance.getHiddenHighlightCount()).toBe(0);
    });

    it("should hide the composer when hideComposer=true", async () => {
        // Join the room
        vi.spyOn(room, "getMyMembership").mockReturnValue(KnownMembership.Join);
        const { asFragment } = await mountRoomView(undefined, { hideComposer: true });

        expect(screen.queryByRole("textbox", { name: "Send an unencrypted message…" })).not.toBeInTheDocument();
        expect(asFragment()).toMatchSnapshot();
    });

    it("should hide the header when hideHeader=true", async () => {
        // Join the room
        vi.spyOn(room, "getMyMembership").mockReturnValue(KnownMembership.Join);
        const { asFragment } = await mountRoomView(undefined, { hideHeader: true });

        // Check that the room name button in the header is not rendered
        expect(screen.queryByRole("button", { name: room.name })).not.toBeInTheDocument();
        expect(asFragment()).toMatchSnapshot();
    });

    it("should hide the right panel when hideRightPanel=true", async () => {
        // Join the room
        vi.spyOn(room, "getMyMembership").mockReturnValue(KnownMembership.Join);
        const { asFragment, rerender } = await mountRoomView(undefined);

        defaultDispatcher.dispatch<ViewUserPayload>(
            {
                action: Action.ViewUser,
                member: undefined,
            },
            true,
        );

        // Check that the right panel is rendered
        await expect(screen.findByTestId("right-panel")).resolves.toBeTruthy();
        // Now rerender with hideRightPanel=true
        rerender(<RoomView threepidInvite={undefined} forceTimeline={false} hideRightPanel={true} />);
        // Check that the right panel is not rendered
        await expect(screen.findByTestId("right-panel")).rejects.toThrow();
        expect(asFragment()).toMatchSnapshot();
    });

    it("should hide the pinned message banner when hidePinnedMessageBanner=true", async () => {
        // Join the room
        vi.spyOn(room, "getMyMembership").mockReturnValue(KnownMembership.Join);

        const pinnedEvent = new MatrixEvent({
            type: EventType.RoomMessage,
            sender: "@alice:example.org",
            content: {
                body: "First pinned message",
                msgtype: "m.text",
            },
            room_id: room.roomId,
            origin_server_ts: 0,
            event_id: "$eventId",
        });

        vi.spyOn(pinnedEventHooks, "usePinnedEvents").mockReturnValue([pinnedEvent.getId()!]);
        vi.spyOn(pinnedEventHooks, "useSortedFetchedPinnedEvents").mockReturnValue([pinnedEvent]);

        const { asFragment, rerender } = await mountRoomView(undefined);
        // Check that the pinned message banner is rendered
        await expect(screen.findByTestId("pinned-message-banner")).resolves.toBeTruthy();
        // Now rerender with hidePinnedMessagesBanner=true
        rerender(<RoomView threepidInvite={undefined} forceTimeline={false} hidePinnedMessageBanner={true} />);
        // Check that the pinned message banner is not rendered
        await expect(screen.findByTestId("pinned-message-banner")).rejects.toThrow();
        expect(asFragment()).toMatchSnapshot();
    });

    describe("initial event", () => {
        let event: MatrixEvent;

        beforeEach(() => {
            vi.spyOn(room, "getMyMembership").mockReturnValue(KnownMembership.Join);
            event = mkMessage({ room: room.roomId, user: "@bob:example.org", msg: "Hello", event: true });
            room.getUnfilteredTimelineSet().addLiveEvent(event, { addToState: false });
        });

        // See https://github.com/element-hq/element-web/issues/27312
        it("stops showing a highlighted permalink when the room is viewed again without an event", async () => {
            const ref = createRef<RoomView>();
            await mountRoomView(ref);

            // Open a permalink, as clicking a search result does
            await act(() =>
                stores.roomViewStore.viewRoom({
                    action: Action.ViewRoom,
                    room_id: room.roomId,
                    event_id: event.getId(),
                    highlighted: true,
                    metricsTrigger: undefined,
                }),
            );
            await flushPromises();
            expect(ref.current!.state.initialEventId).toBe(event.getId());
            expect(ref.current!.state.isInitialEventHighlighted).toBe(true);

            // Jump to the bottom, which views the room without an event
            await act(() =>
                stores.roomViewStore.viewRoom({
                    action: Action.ViewRoom,
                    room_id: room.roomId,
                    metricsTrigger: undefined,
                }),
            );
            await flushPromises();

            expect(ref.current!.state.initialEventId).toBeUndefined();
            expect(ref.current!.state.isInitialEventHighlighted).toBe(false);
            // The timeline must not put the old event back into the store once it has loaded
            expect(stores.roomViewStore.getInitialEventId()).toBeNull();
        });

        it("keeps a restored scroll position when the store updates without an event", async () => {
            stores.roomScrollStateStore.setScrollState(room.roomId, { focussedEvent: event.getId()!, pixelOffset: 10 });
            const ref = createRef<RoomView>();
            await mountRoomView(ref);
            expect(ref.current!.state.initialEventId).toBe(event.getId());

            // A store update which is not about the timeline position
            await act(() =>
                defaultDispatcher.dispatch(
                    { action: "reply_to_event", event, context: TimelineRenderingType.Room },
                    true,
                ),
            );
            expect(stores.roomViewStore.getQuotingEvent()).toBe(event);
            await flushPromises();

            expect(ref.current!.state.initialEventId).toBe(event.getId());
        });

        it("keeps the right panel opened while the initial event is fetched", async () => {
            const fetched = mkMessage({ room: room.roomId, user: "@bob:example.org", msg: "Fetched", event: true });
            let resolveFetch!: (event: MatrixEvent) => void;
            vi.spyOn(EventUtils, "fetchInitialEvent").mockImplementation(
                () => new Promise((resolve) => (resolveFetch = resolve)),
            );
            await mountRoomView();

            // Follow a link to an event the room view has to fetch, and open the room info meanwhile
            await act(() =>
                stores.roomViewStore.viewRoom({
                    action: Action.ViewRoom,
                    room_id: room.roomId,
                    event_id: fetched.getId(),
                    metricsTrigger: undefined,
                }),
            );
            act(() => stores.rightPanelStore.setCard({ phase: RightPanelPhases.RoomSummary }, true, room.roomId));
            room.getUnfilteredTimelineSet().addLiveEvent(fetched, { addToState: false });
            await act(async () => {
                resolveFetch(fetched);
                await flushPromises();
            });

            expect(screen.getByTestId("right-panel")).toBeTruthy();
        });
    });

    describe("enableReadReceiptsAndMarkersOnActivity", () => {
        it.each([
            {
                enabled: false,
                testName: "should send read receipts and update read marker on focus when disabled",
                checkCall: (sendReadReceiptsSpy: Mock, updateReadMarkerSpy: Mock) => {
                    expect(sendReadReceiptsSpy).toHaveBeenCalled();
                    expect(updateReadMarkerSpy).toHaveBeenCalled();
                },
            },
            {
                enabled: true,
                testName: "should not send read receipts and update read marker on focus when enabled",
                checkCall: (sendReadReceiptsSpy: Mock, updateReadMarkerSpy: Mock) => {
                    expect(sendReadReceiptsSpy).not.toHaveBeenCalled();
                    expect(updateReadMarkerSpy).not.toHaveBeenCalled();
                },
            },
        ])("$testName", async ({ enabled, checkCall }) => {
            // Join the room
            vi.spyOn(room, "getMyMembership").mockReturnValue(KnownMembership.Join);
            const ref = createRef<RoomView>();
            await mountRoomView(ref, {
                enableReadReceiptsAndMarkersOnActivity: enabled,
            });

            // Wait for the timeline to be rendered
            await waitFor(() => expect(screen.getByTestId("timeline")).not.toBeNull());

            // Get the RoomView instance and mock the messagePanel methods
            const instance = ref.current!;
            const sendReadReceiptsSpy = vi.fn();
            const updateReadMarkerSpy = vi.fn();
            // @ts-ignore - accessing private property for testing
            instance.messagePanel = {
                sendReadReceipts: sendReadReceiptsSpy,
                updateReadMarker: updateReadMarkerSpy,
                getScrollState: vi.fn(),
            };

            // Find the main RoomView div and trigger focus
            const timeline = screen.getByTestId("timeline");
            fireEvent.focus(timeline);

            // Verify that sendReadReceipts and updateReadMarker were called or not based on the enabled state
            checkCall(sendReadReceiptsSpy, updateReadMarkerSpy);
        });
    });

    describe("invites", () => {
        beforeEach(() => {
            const member = new RoomMember(room.roomId, cli.getSafeUserId());
            member.membership = KnownMembership.Invite;
            member.events.member = new MatrixEvent({
                sender: "@bob:example.org",
                content: { membership: KnownMembership.Invite },
            });
            room.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Invite);
            room.getMember = vi.fn().mockReturnValue(member);
        });

        it("renders an invite room", async () => {
            const { asFragment } = await mountRoomView();
            expect(asFragment()).toMatchSnapshot();
        });

        it("handles accepting an invite", async () => {
            const { getByRole } = await mountRoomView();

            fireEvent.click(getByRole("button", { name: "Accept" }));

            await expect(untilDispatch(Action.JoinRoomReady, defaultDispatcher)).resolves.toStrictEqual(
                expect.objectContaining({
                    roomId: "!roomviewinviteshandlesacceptinganinvite:example.org",
                }),
            );
        });
        it("handles declining an invite", async () => {
            const { getByRole } = await mountRoomView();
            vi.spyOn(Modal, "createDialog").mockReturnValue({
                finished: Promise.resolve([true, false, false]),
                close: vi.fn(),
            });
            await fireEvent.click(getByRole("button", { name: "Decline" }));
            await waitFor(() => expect(cli.leave).toHaveBeenCalledWith(room.roomId));
            expect(cli.setIgnoredUsers).not.toHaveBeenCalled();
        });
        it("handles declining an invite and ignoring the user", async () => {
            const { getByRole } = await mountRoomView();
            cli.getIgnoredUsers.mockReturnValue(["@carol:example.org"]);
            vi.spyOn(Modal, "createDialog").mockReturnValue({
                finished: Promise.resolve([true, true, false]),
                close: vi.fn(),
            });
            await act(() => fireEvent.click(getByRole("button", { name: "Decline and block" })));
            expect(cli.leave).toHaveBeenCalledWith(room.roomId);
            expect(cli.setIgnoredUsers).toHaveBeenCalledWith(["@carol:example.org", "@bob:example.org"]);
        });
        it("prevents ignoring own user", async () => {
            const member = new RoomMember(room.roomId, cli.getSafeUserId());
            member.membership = KnownMembership.Invite;
            member.events.member = new MatrixEvent({
                /*
                It doesn't matter that this is an invite event coming from own user, we just
                want to simulate a situation where the sender of the membership event somehow
                ends up being own user.
                 */
                sender: cli.getSafeUserId(),
                content: { membership: KnownMembership.Invite },
            });
            vi.spyOn(room, "getMyMembership").mockReturnValue(KnownMembership.Invite);
            vi.spyOn(room, "getMember").mockReturnValue(member);

            const { getByRole } = await mountRoomView();
            cli.getIgnoredUsers.mockReturnValue(["@carol:example.org"]);
            vi.spyOn(Modal, "createDialog").mockReturnValue({
                finished: Promise.resolve([true, true, false]),
                close: vi.fn(),
            });

            await act(() => fireEvent.click(getByRole("button", { name: "Decline and block" })));

            // Should show error in a modal dialog
            await waitFor(() => {
                expect(Modal.createDialog).toHaveBeenLastCalledWith(ErrorDialog, {
                    title: "Failed to reject invite",
                    description: "Cannot determine which user to ignore since the member event has changed.",
                });
            });

            // The ignore call should not go through
            expect(cli.setIgnoredUsers).not.toHaveBeenCalled();
        });
        it("handles declining an invite and reporting the room", async () => {
            const { getByRole } = await mountRoomView();
            vi.spyOn(Modal, "createDialog").mockReturnValue({
                finished: Promise.resolve([true, false, "with a reason"]),
                close: vi.fn(),
            });
            await fireEvent.click(getByRole("button", { name: "Decline and block" }));
            expect(cli.leave).toHaveBeenCalledWith(room.roomId);
            expect(cli.reportRoom).toHaveBeenCalledWith(room.roomId, "with a reason");
        });
    });

    describe("when there is an old room", () => {
        let instance: RoomView;
        let oldRoom: Room;

        beforeEach(async () => {
            instance = await getRoomViewInstance();
            oldRoom = new Room("!old:example.com", cli, cli.getSafeUserId());
            rooms.set(oldRoom.roomId, oldRoom);
            vi.spyOn(room, "findPredecessor").mockReturnValue({ roomId: oldRoom.roomId });
        });

        it("and it has 0 unreads, getHiddenHighlightCount should return 0", async () => {
            vi.spyOn(oldRoom, "getUnreadNotificationCount").mockReturnValue(0);
            expect(instance.getHiddenHighlightCount()).toBe(0);
        });

        it("and it has 23 unreads, getHiddenHighlightCount should return 23", async () => {
            vi.spyOn(oldRoom, "getUnreadNotificationCount").mockReturnValue(23);
            expect(instance.getHiddenHighlightCount()).toBe(23);
        });
    });

    it("updates url preview visibility on encryption state change", async () => {
        room.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Join);
        vi.spyOn(cli, "getCrypto").mockReturnValue(crypto);
        // we should be starting unencrypted
        expect(await cli.getCrypto()?.isEncryptionEnabledInRoom(room.roomId)).toEqual(false);

        const roomViewInstance = await getRoomViewInstance();

        // in a default (non-encrypted room, it should start out with url previews enabled)
        // This is a white-box test in that we're asserting things about the state, which
        // is not ideal, but asserting that a URL preview just isn't there could risk the
        // test being invalid because the previews just hasn't rendered yet. This feels
        // like the safest way I think?
        // This also relies on the default settings being URL previews on normally and
        // off for e2e rooms because 1) it's probably useful to assert this and
        // 2) SettingsStore is a static class and so very hard to mock out.
        expect(roomViewInstance.state.showUrlPreview).toBe(true);

        // now enable encryption
        vi.spyOn(cli.getCrypto()!, "isEncryptionEnabledInRoom").mockResolvedValue(true);

        // and fake an encryption event into the room to prompt it to re-check
        act(() => {
            const encryptionEvent = new MatrixEvent({
                type: EventType.RoomEncryption,
                sender: cli.getUserId()!,
                content: {},
                event_id: "someid",
                room_id: room.roomId,
            });
            const roomState = room.getLiveTimeline().getState(EventTimeline.FORWARDS)!;
            cli.emit(RoomStateEvent.Events, encryptionEvent, roomState, null);
        });

        // URL previews should now be disabled
        await waitFor(() => expect(roomViewInstance.state.showUrlPreview).toBe(false));
    });

    it("should not display the timeline when the room encryption is loading", async () => {
        vi.spyOn(room, "getMyMembership").mockReturnValue(KnownMembership.Join);
        vi.spyOn(cli, "getCrypto").mockReturnValue(crypto);
        const deferred = Promise.withResolvers<boolean>();
        vi.spyOn(cli.getCrypto()!, "isEncryptionEnabledInRoom").mockImplementation(() => deferred.promise);

        const { asFragment, container } = await mountRoomView();
        expect(container.querySelector(".mx_RoomView_messagePanel")).toBeNull();
        expect(asFragment()).toMatchSnapshot();

        deferred.resolve(true);
        await waitFor(() => expect(container.querySelector(".mx_RoomView_messagePanel")).not.toBeNull());
        expect(asFragment()).toMatchSnapshot();
    });

    it("updates live timeline when a timeline reset happens", async () => {
        const roomViewInstance = await getRoomViewInstance();
        const oldTimeline = roomViewInstance.state.liveTimeline;

        act(() => room.getUnfilteredTimelineSet().resetLiveTimeline());
        expect(roomViewInstance.state.liveTimeline).not.toEqual(oldTimeline);
    });

    it("should update when the e2e status when the user verification changed", async () => {
        room.currentState.setStateEvents([
            mkRoomMemberJoinEvent(cli.getSafeUserId(), room.roomId),
            mkRoomMemberJoinEvent("user@example.com", room.roomId),
        ]);
        room.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Join);
        // Not all the calls to cli.isRoomEncrypted are migrated, so we need to mock both.
        vi.mocked(cli.isRoomEncrypted).mockReturnValue(true);
        vi.spyOn(cli, "getCrypto").mockReturnValue(crypto);
        vi.spyOn(cli.getCrypto()!, "isEncryptionEnabledInRoom").mockResolvedValue(true);
        vi.spyOn(cli.getCrypto()!, "getUserVerificationStatus").mockResolvedValue(
            new UserVerificationStatus(false, false, false),
        );
        vi.spyOn(cli.getCrypto()!, "getUserDeviceInfo").mockResolvedValue(
            new Map([["user@example.com", new Map<string, any>()]]),
        );

        const { container } = await renderRoomView();
        // We no longer show the grey shield for encrypted rooms, so it should not be there.
        await waitFor(() => expect(container.querySelector(".mx_E2EIcon")).not.toBeInTheDocument());

        const verificationStatus = new UserVerificationStatus(true, true, false);
        vi.spyOn(cli.getCrypto()!, "getUserVerificationStatus").mockResolvedValue(verificationStatus);
        cli.emit(CryptoEvent.UserTrustStatusChanged, cli.getSafeUserId(), verificationStatus);
        await waitFor(() =>
            expect(container.querySelector(".mx_E2EIcon")).toHaveAccessibleName("Everyone in this room is verified"),
        );
    });

    describe("video rooms", () => {
        beforeEach(async () => {
            await setupAsyncStoreWithClient(CallStore.instance, MatrixClientPeg.safeGet());
            // Make it a video room
            room.isElementVideoRoom = () => true;
            await SettingsStore.setValue("feature_video_rooms", null, SettingLevel.DEVICE, true);
        });

        it("opens the chat panel by default", async () => {
            vi.spyOn(NotificationState.prototype, "isUnread", "get").mockReturnValue(false);
            await mountRoomView();
            expect(stores.rightPanelStore.isOpen).toEqual(true);
            expect(stores.rightPanelStore.currentCard.phase).toEqual(RightPanelPhases.Timeline);
        });

        it("should render joined video room view", async () => {
            vi.spyOn(room, "getMyMembership").mockReturnValue(KnownMembership.Join);
            const { asFragment } = await mountRoomView();
            expect(asFragment()).toMatchSnapshot();
        });

        it("should open timeline card when navigating to permalink", async () => {
            vi.spyOn(room, "getMyMembership").mockReturnValue(KnownMembership.Join);
            await mountRoomView();

            stores.rightPanelStore.setCard({ phase: RightPanelPhases.RoomSummary });

            expect(stores.rightPanelStore.isOpen).toEqual(true);
            expect(stores.rightPanelStore.currentCard.phase).not.toEqual(RightPanelPhases.Timeline);

            await stores.roomViewStore.viewRoom({
                action: Action.ViewRoom,
                room_id: stores.roomViewStore.getRoomId()!,
                event_id: "$eventId",
                metricsTrigger: undefined,
            });

            expect(stores.rightPanelStore.isOpen).toEqual(true);
            expect(stores.rightPanelStore.currentCard.phase).toEqual(RightPanelPhases.Timeline);
        });
    });

    describe("following a link to a thread reply that has to be fetched", () => {
        it("shows the right panel when the store opens it before the room view's first update is applied", async () => {
            vi.spyOn(room, "getMyMembership").mockReturnValue(KnownMembership.Join);
            const rootEvent = mkEvent({
                event: true,
                type: EventType.RoomMessage,
                user: "@alice:example.org",
                room: room.roomId,
                content: {},
            });
            const reply = mkEvent({
                event: true,
                type: EventType.RoomMessage,
                user: "@alice:example.org",
                room: room.roomId,
                content: {},
            });
            vi.spyOn(reply, "getThread").mockReturnValue({ rootEvent } as Thread);
            let resolveFetch!: (event: MatrixEvent) => void;
            vi.spyOn(EventUtils, "fetchInitialEvent").mockImplementation(
                () => new Promise((resolve) => (resolveFetch = resolve)),
            );

            // A link from another room: the room view mounts with the reply still being fetched
            await act(() =>
                stores.roomViewStore.viewRoom({
                    action: Action.ViewRoom,
                    room_id: room.roomId,
                    event_id: reply.getId(),
                    highlighted: true,
                    metricsTrigger: undefined,
                }),
            );
            await mountRoomView();

            // Opening the thread updates the right panel store while React still holds the update that sets the room
            await act(async () => {
                resolveFetch(reply);
                for (let i = 0; i < 5; i++) await Promise.resolve();
                stores.rightPanelStore.setCard({ phase: RightPanelPhases.RoomSummary }, true, room.roomId);
            });

            await expect(screen.findByTestId("right-panel")).resolves.toBeTruthy();
        });
    });

    describe("following a link to an edit or a reaction", () => {
        /** Open a link to an edit or a reaction of a thread reply that the room view has to fetch. */
        async function linkToRelation(relType: RelationType, { replyFound = true } = {}) {
            vi.spyOn(room, "getMyMembership").mockReturnValue(KnownMembership.Join);
            const rootEvent = mkEvent({
                event: true,
                type: EventType.RoomMessage,
                user: "@alice:example.org",
                room: room.roomId,
                content: {},
            });
            const reply = mkEvent({
                event: true,
                type: EventType.RoomMessage,
                user: "@alice:example.org",
                room: room.roomId,
                content: {},
            });
            vi.spyOn(reply, "getThread").mockReturnValue({ rootEvent } as Thread);
            const relation = mkEvent({
                event: true,
                type: relType === RelationType.Replace ? EventType.RoomMessage : EventType.Reaction,
                user: "@alice:example.org",
                room: room.roomId,
                content: { "m.relates_to": { rel_type: relType, event_id: reply.getId() } },
            });
            const fetch = vi
                .spyOn(EventUtils, "fetchInitialEvent")
                .mockImplementation(async (client, roomId, eventId) =>
                    eventId === relation.getId() ? relation : replyFound ? reply : null,
                );
            const dispatch = vi.spyOn(defaultDispatcher, "dispatch");

            await act(() =>
                stores.roomViewStore.viewRoom({
                    action: Action.ViewRoom,
                    room_id: room.roomId,
                    event_id: relation.getId(),
                    highlighted: true,
                    metricsTrigger: undefined,
                }),
            );
            return { reply, relation, fetch, dispatch };
        }

        it.each([
            ["an edit", RelationType.Replace],
            ["a reaction", RelationType.Annotation],
        ])("opens the thread at the reply %s applies to", async (_, relType) => {
            const { reply, dispatch } = await linkToRelation(relType);
            await mountRoomView();

            await waitFor(() =>
                expect(dispatch).toHaveBeenCalledWith(
                    expect.objectContaining({ action: Action.ShowThread, initialEvent: reply }),
                ),
            );
        });

        it("opens the edit itself if the message it applies to can't be loaded", async () => {
            const { relation } = await linkToRelation(RelationType.Replace, { replyFound: false });
            // The edit is in the room's timeline, so the timeline can load at it
            room.getUnfilteredTimelineSet().addLiveEvent(relation, { addToState: false });
            const ref = createRef<RoomView>();
            await mountRoomView(ref);

            expect(ref.current!.state.initialEventId).toBe(relation.getId());
        });

        it("opens the edit itself when hidden events are shown, as it has its own tile then", async () => {
            await SettingsStore.setValue("showHiddenEventsInTimeline", null, SettingLevel.DEVICE, true);
            try {
                const { reply, relation, fetch } = await linkToRelation(RelationType.Replace);
                await mountRoomView();

                await waitFor(() =>
                    expect(fetch).toHaveBeenCalledWith(expect.anything(), room.roomId, relation.getId()),
                );
                await act(async () => {
                    for (let i = 0; i < 5; i++) await Promise.resolve();
                });
                expect(fetch).not.toHaveBeenCalledWith(expect.anything(), room.roomId, reply.getId());
            } finally {
                await SettingsStore.setValue("showHiddenEventsInTimeline", null, SettingLevel.DEVICE, null);
            }
        });
    });

    describe("group calls", () => {
        beforeEach(async () => {
            await setupAsyncStoreWithClient(CallStore.instance, MatrixClientPeg.safeGet());
            vi.spyOn(room, "getMyMembership").mockReturnValue(KnownMembership.Join);
        });

        it("opens the chat panel if there are unread messages while a widget is maximised", async () => {
            const maximisedSpy = vi.spyOn(stores.widgetLayoutStore, "hasMaximisedWidget").mockReturnValue(true);
            const unreadSpy = vi.spyOn(NotificationState.prototype, "isUnread", "get").mockReturnValue(true);
            await mountRoomView();
            expect(stores.rightPanelStore.isOpen).toEqual(true);
            expect(stores.rightPanelStore.currentCard.phase).toEqual(RightPanelPhases.Timeline);
            // This file does not restore mocks between tests, and both spies are on shared objects
            maximisedSpy.mockRestore();
            unreadSpy.mockRestore();
        });

        it("hides the right panel chat when closing a call", async () => {
            await mountRoomView();

            // Open the call
            await act(() =>
                stores.roomViewStore.viewRoom({
                    action: Action.ViewRoom,
                    room_id: stores.roomViewStore.getRoomId()!,
                    event_id: "$eventId",
                    metricsTrigger: undefined,
                    view_call: true,
                }),
            );
            // Open the chat in the right panel
            act(() => stores.rightPanelStore.setCard({ phase: RightPanelPhases.Timeline }));
            // Chat should be visible in the right panel
            await findByRole(await screen.findByRole("complementary"), "heading", { name: "Chat" });

            // Close the call
            await act(() =>
                stores.roomViewStore.viewRoom({
                    action: Action.ViewRoom,
                    room_id: stores.roomViewStore.getRoomId()!,
                    event_id: "$eventId",
                    metricsTrigger: undefined,
                    view_call: false,
                }),
            );
            // Right panel should be gone
            expect(screen.queryByRole("complementary")).toBe(null);
            // Opening the right panel again should just show the room summary
            act(() => stores.rightPanelStore.show(room.roomId));
            await findByRole(await screen.findByRole("complementary"), "heading", { name: room.roomId });
        });

        it("hides the right panel chat when returning to a room that previously showed a call", async () => {
            const room2 = new Room(`!roomswitchtest:example.org`, cli, "@alice:example.org");
            rooms.set(room2.roomId, room2);
            await mountRoomView();

            // Open the call
            await act(() =>
                stores.roomViewStore.viewRoom({
                    action: Action.ViewRoom,
                    room_id: room.roomId,
                    event_id: "$eventId",
                    metricsTrigger: undefined,
                    view_call: true,
                }),
            );
            // Open the chat in the right panel
            act(() => stores.rightPanelStore.setCard({ phase: RightPanelPhases.Timeline }));
            // Chat should be visible in the right panel
            await findByRole(await screen.findByRole("complementary"), "heading", { name: "Chat" });

            // Navigate away to another room
            await act(() =>
                stores.roomViewStore.viewRoom({
                    action: Action.ViewRoom,
                    room_id: room2.roomId,
                    event_id: "$eventId",
                    metricsTrigger: undefined,
                }),
            );
            // Navigate back to the original room
            await act(() =>
                stores.roomViewStore.viewRoom({
                    action: Action.ViewRoom,
                    room_id: room.roomId,
                    event_id: "$eventId",
                    metricsTrigger: undefined,
                }),
            );
            // Right panel should be gone
            expect(screen.queryByRole("complementary")).toBe(null);
        });
    });

    describe("for a local room", () => {
        let localRoom: LocalRoom;

        beforeEach(async () => {
            localRoom = room = await createDmLocalRoom(cli, [new DirectoryMember({ user_id: "@user:example.com" })]);
            rooms.set(localRoom.roomId, localRoom);
            cli.store.storeRoom(room);
        });

        it("should remove the room from the store on unmount", async () => {
            const { unmount } = await renderRoomView();
            unmount();
            expect(cli.store.removeRoom).toHaveBeenCalledWith(room.roomId);
        });

        describe("in state NEW", () => {
            it("should match the snapshot", async () => {
                const { container } = await renderRoomView();
                expect(container).toMatchSnapshot();
            });

            describe("that is encrypted", () => {
                beforeEach(() => {
                    // Not all the calls to cli.isRoomEncrypted are migrated, so we need to mock both.
                    vi.mocked(cli.isRoomEncrypted).mockReturnValue(true);
                    vi.spyOn(cli, "getCrypto").mockReturnValue(crypto);
                    vi.spyOn(cli.getCrypto()!, "isEncryptionEnabledInRoom").mockResolvedValue(true);
                    vi.spyOn(cli.getCrypto()!, "getUserVerificationStatus").mockResolvedValue(
                        new UserVerificationStatus(false, false, false),
                    );
                    localRoom.encrypted = true;
                    localRoom.currentState.setStateEvents([
                        new MatrixEvent({
                            event_id: `~${localRoom.roomId}:${cli.makeTxnId()}`,
                            type: EventType.RoomEncryption,
                            content: {
                                algorithm: MEGOLM_ENCRYPTION_ALGORITHM,
                            },
                            sender: cli.getUserId()!,
                            state_key: "",
                            room_id: localRoom.roomId,
                            origin_server_ts: Date.now(),
                        }),
                    ]);
                });

                it("should match the snapshot", async () => {
                    const { container } = await renderRoomView();
                    await waitFor(() => expect(container).toMatchSnapshot());
                });
            });
        });

        it("in state CREATING should match the snapshot", async () => {
            localRoom.state = LocalRoomState.CREATING;
            const { container } = await renderRoomView();
            expect(container).toMatchSnapshot();
        });

        describe("in state ERROR", () => {
            beforeEach(async () => {
                localRoom.state = LocalRoomState.ERROR;
            });

            it("should match the snapshot", async () => {
                const { container } = await renderRoomView();
                expect(container).toMatchSnapshot();
            });

            it("clicking retry should set the room state to new dispatch a local room event", async () => {
                vi.spyOn(defaultDispatcher, "dispatch");
                const { getByText } = await renderRoomView();
                fireEvent.click(getByText("Retry"));
                expect(localRoom.state).toBe(LocalRoomState.NEW);
                expect(defaultDispatcher.dispatch).toHaveBeenCalledWith({
                    action: "local_room_event",
                    roomId: room.roomId,
                });
            });
        });
    });

    describe("when rendering a DM room with a single third-party invite", () => {
        beforeEach(async () => {
            room.currentState.setStateEvents([
                mkRoomMemberJoinEvent(cli.getSafeUserId(), room.roomId),
                mkThirdPartyInviteEvent(cli.getSafeUserId(), "user@example.com", room.roomId),
            ]);
            vi.spyOn(DMRoomMap.shared(), "getUserIdForRoomId").mockReturnValue(cli.getSafeUserId());
            vi.spyOn(DMRoomMap.shared(), "getRoomIds").mockReturnValue(new Set([room.roomId]));
            vi.spyOn(cli, "getCrypto").mockReturnValue(crypto);
            vi.spyOn(cli.getCrypto()!, "isEncryptionEnabledInRoom").mockResolvedValue(true);
            await renderRoomView();
        });

        it("should render the »waiting for third-party« view", () => {
            expect(screen.getByText("Waiting for users to join Element")).toBeInTheDocument();
            expect(
                screen.getByText(
                    "Once invited users have joined Element, you will be able to chat and the room will be end-to-end encrypted",
                ),
            ).toBeInTheDocument();

            // no message composer
            expect(screen.queryByText("Send a message…")).not.toBeInTheDocument();
            expect(screen.queryByText("Send an unencrypted message…")).not.toBeInTheDocument();
        });
    });

    it("should show error view if failed to look up room alias", async () => {
        const { asFragment, findByText } = await renderRoomView(false);

        act(() =>
            defaultDispatcher.dispatch<ViewRoomErrorPayload>({
                action: Action.ViewRoomError,
                room_alias: "#addy:server",
                room_id: null,
                err: new MatrixError({ errcode: "M_NOT_FOUND" }),
            }),
        );
        await emitPromise(stores.roomViewStore, UPDATE_EVENT);

        await findByText("Are you sure you're at the right place?");
        expect(asFragment()).toMatchSnapshot();
    });

    describe("rooms the client does not know about", () => {
        beforeEach(() => {
            // All we know about the room is what its summary tells us
            rooms.delete(room.roomId);
        });

        it("peeks into a world readable room", async () => {
            cli.getRoomSummary.mockResolvedValue({
                room_id: room.roomId,
                world_readable: true,
                guest_can_join: true,
                num_joined_members: 1,
            });
            cli.peekInRoom.mockResolvedValue(room);

            const instance = await getRoomViewInstance();

            expect(cli.peekInRoom).toHaveBeenCalledWith(room.roomId);
            expect(instance.state.room).toBe(room);
            expect(instance.state.isPeeking).toBe(true);
            expect(instance.state.peekAndSummaryLoading).toBe(false);
        });

        it("shows the join prompt when peeking fails", async () => {
            cli.getRoomSummary.mockResolvedValue({
                room_id: room.roomId,
                name: "Summary name",
                world_readable: true,
                guest_can_join: true,
                num_joined_members: 1,
            });
            cli.peekInRoom.mockRejectedValue(new MatrixError({ errcode: "M_FORBIDDEN" }));

            const ref = createRef<RoomView>();
            await mountRoomView(ref, { oobData: { name: undefined } });
            const instance = ref.current!;

            expect(screen.getByRole("button", { name: "Join the discussion" })).toBeInTheDocument();
            expect(screen.getByText("Summary name can't be previewed. Do you want to join it?")).toBeInTheDocument();
            expect(instance.state.isPeeking).toBe(false);
        });

        it("does not peek into a room which is not world readable and hands the summary to the store", async () => {
            const summary = {
                room_id: room.roomId,
                membership: KnownMembership.Leave,
                world_readable: false,
                guest_can_join: false,
                num_joined_members: 1,
            };
            cli.getRoomSummary.mockResolvedValue(summary);

            await mountRoomView();

            expect(cli.peekInRoom).not.toHaveBeenCalled();
            expect(screen.getByRole("button", { name: "Join the discussion" })).toBeInTheDocument();
            expect(stores.roomViewStore.getRoomSummary()).toEqual(summary);
        });

        it("peeks into a room we have already joined", async () => {
            cli.getRoomSummary.mockResolvedValue({
                room_id: room.roomId,
                membership: KnownMembership.Join,
                world_readable: false,
                guest_can_join: false,
                num_joined_members: 1,
            });
            cli.peekInRoom.mockResolvedValue(room);

            const instance = await getRoomViewInstance();

            expect(cli.peekInRoom).toHaveBeenCalledWith(room.roomId);
            expect(instance.state.room).toBe(room);
            expect(instance.state.peekAndSummaryLoading).toBe(false);
        });
    });

    describe("knock rooms", () => {
        const client = createTestClient();

        beforeEach(() => {
            vi.spyOn(SettingsStore, "getValue").mockImplementation((setting) => setting === "feature_ask_to_join");
            vi.spyOn(room, "getJoinRule").mockReturnValue(JoinRule.Knock);
            vi.spyOn(defaultDispatcher, "dispatch");
        });

        it("allows to request to join", async () => {
            vi.spyOn(MatrixClientPeg, "safeGet").mockReturnValue(client);
            vi.spyOn(client, "knockRoom").mockResolvedValue({ room_id: room.roomId });

            await mountRoomView();
            fireEvent.click(screen.getByRole("button", { name: "Request to join" }));
            await untilDispatch(Action.SubmitAskToJoin, defaultDispatcher);

            expect(defaultDispatcher.dispatch).toHaveBeenCalledWith({
                action: "submit_ask_to_join",
                roomId: room.roomId,
                opts: { reason: undefined },
            });
        });

        it("allows to request to join a room we don't know about yet", async () => {
            rooms.delete(room.roomId);
            cli.getRoomSummary.mockResolvedValue({
                room_id: room.roomId,
                join_rule: JoinRule.Knock,
                world_readable: false,
                guest_can_join: false,
                num_joined_members: 1,
            });

            await mountRoomView();

            expect(screen.getByRole("heading", { name: "Ask to join?" })).toBeInTheDocument();
            expect(cli.peekInRoom).not.toHaveBeenCalled();
        });

        it("shows the join prompt instead of asking to join for a member of an allowed space", async () => {
            const spaceId = "!space:example.org";
            const space = new Room(spaceId, cli, cli.getSafeUserId());
            vi.spyOn(space, "getMyMembership").mockReturnValue(KnownMembership.Join);
            rooms.set(spaceId, space);
            rooms.delete(room.roomId);
            cli.getRoomSummary.mockResolvedValue({
                room_id: room.roomId,
                join_rule: JoinRule.KnockRestricted,
                allowed_room_ids: [spaceId],
                world_readable: false,
                guest_can_join: false,
                num_joined_members: 1,
            });

            await mountRoomView();

            expect(screen.getByRole("button", { name: "Join the discussion" })).toBeInTheDocument();
            expect(screen.queryByRole("heading", { name: "Ask to join?" })).not.toBeInTheDocument();
        });

        it("shows the join prompt when the room summary cannot be fetched", async () => {
            rooms.delete(room.roomId);
            cli.getRoomSummary.mockRejectedValue(new MatrixError({ errcode: "M_NOT_FOUND" }));

            await mountRoomView();

            expect(screen.getByRole("button", { name: "Join the discussion" })).toBeInTheDocument();
        });

        it("allows to cancel a join request", async () => {
            vi.spyOn(MatrixClientPeg, "safeGet").mockReturnValue(client);
            vi.spyOn(client, "leave").mockResolvedValue({});
            vi.spyOn(room, "getMyMembership").mockReturnValue(KnownMembership.Knock);

            await mountRoomView();
            fireEvent.click(screen.getByRole("button", { name: "Cancel request" }));
            await untilDispatch(Action.CancelAskToJoin, defaultDispatcher);

            expect(defaultDispatcher.dispatch).toHaveBeenCalledWith({
                action: "cancel_ask_to_join",
                roomId: room.roomId,
            });
        });
    });

    describe("message search", () => {
        const stubElementHover = (el: Element): (() => void) => {
            const original = HTMLElement.prototype.matches;
            const spy = vi.spyOn(HTMLElement.prototype, "matches").mockImplementation(function (
                this: HTMLElement,
                selector: string,
            ) {
                if (selector === ":hover") return this === el;
                return original.call(this, selector);
            });
            return () => spy.mockRestore();
        };

        it("should close search results when edit is clicked", async () => {
            room.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Join);

            const eventMapper = (obj: Partial<IEvent>) => new MatrixEvent(obj);

            const roomViewRef = createRef<RoomView>();
            const { container, getByText, findByLabelText } = await mountRoomView(roomViewRef);
            await waitFor(() => expect(roomViewRef.current).toBeTruthy());
            // @ts-ignore - triggering a search organically is a lot of work
            act(() =>
                roomViewRef.current!.setState({
                    search: {
                        searchId: 1,
                        roomId: room.roomId,
                        term: "search term",
                        scope: SearchScope.Room,
                        promise: Promise.resolve({
                            results: [
                                SearchResult.fromJson(
                                    {
                                        rank: 1,
                                        result: {
                                            content: {
                                                body: "search term",
                                                msgtype: "m.text",
                                            },
                                            type: "m.room.message",
                                            event_id: "$eventId",
                                            sender: cli.getSafeUserId(),
                                            origin_server_ts: 123456789,
                                            room_id: room.roomId,
                                        },
                                        context: {
                                            events_before: [],
                                            events_after: [],
                                            profile_info: {},
                                        },
                                    },
                                    eventMapper,
                                ),
                            ],
                            highlights: [],
                            count: 1,
                        }),
                        inProgress: false,
                        count: 1,
                    },
                }),
            );

            await waitFor(() => {
                expect(container.querySelector(".mx_RoomView_searchResultsPanel")).toBeVisible();
            });

            const searchResultTile = getByText("search term").closest(".mx_EventTile");
            expect(searchResultTile).not.toBeNull();

            const unhover = stubElementHover(searchResultTile!);
            await userEvent.hover(searchResultTile!);
            await userEvent.click(await findByLabelText("Edit"), { skipHover: true });
            unhover();

            await waitFor(() => {
                expect(container.querySelector(".mx_RoomView_searchResultsPanel")).not.toBeInTheDocument();
            });
        });

        it("should switch rooms when edit is clicked on a search result for a different room", async () => {
            const room2 = new Room(`!roomswitchtest:example.org`, cli, "@alice:example.org");
            rooms.set(room2.roomId, room2);

            room.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Join);

            const eventMapper = (obj: Partial<IEvent>) => new MatrixEvent(obj);

            const roomViewRef = createRef<RoomView>();
            const { container, getByText, findByLabelText } = await mountRoomView(roomViewRef);
            await waitFor(() => expect(roomViewRef.current).toBeTruthy());
            // @ts-ignore - triggering a search organically is a lot of work
            act(() =>
                roomViewRef.current!.setState({
                    search: {
                        searchId: 1,
                        roomId: room.roomId,
                        term: "search term",
                        scope: SearchScope.All,
                        promise: Promise.resolve({
                            results: [
                                SearchResult.fromJson(
                                    {
                                        rank: 1,
                                        result: {
                                            content: {
                                                body: "search term",
                                                msgtype: "m.text",
                                            },
                                            type: "m.room.message",
                                            event_id: "$eventId",
                                            sender: cli.getSafeUserId(),
                                            origin_server_ts: 123456789,
                                            room_id: room2.roomId,
                                        },
                                        context: {
                                            events_before: [],
                                            events_after: [],
                                            profile_info: {},
                                        },
                                    },
                                    eventMapper,
                                ),
                            ],
                            highlights: [],
                            count: 1,
                        }),
                        inProgress: false,
                        count: 1,
                    },
                }),
            );

            await waitFor(() => {
                expect(container.querySelector(".mx_RoomView_searchResultsPanel")).toBeVisible();
            });
            const prom = untilDispatch(Action.ViewRoom, defaultDispatcher);

            const searchResultTile = getByText("search term").closest(".mx_EventTile");
            expect(searchResultTile).not.toBeNull();

            const unhover = stubElementHover(searchResultTile!);
            await userEvent.hover(searchResultTile!);
            await userEvent.click(await findByLabelText("Edit"), { skipHover: true });
            unhover();

            await expect(prom).resolves.toEqual(expect.objectContaining({ room_id: room2.roomId }));
        });

        it("should pre-fill search field on FocusMessageSearch dispatch", async () => {
            room.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Join);

            const roomViewRef = createRef<RoomView>();
            const { findByPlaceholderText } = await mountRoomView(roomViewRef);
            await waitFor(() => expect(roomViewRef.current).toBeTruthy());

            act(() =>
                defaultDispatcher.dispatch({
                    action: Action.FocusMessageSearch,
                    initialText: "search term",
                }),
            );

            await expect(findByPlaceholderText("Search messages…")).resolves.toHaveValue("search term");
        });
    });

    // Regression test for https://github.com/element-hq/element-web/issues/29072
    it("does not force a reload on sync unless the client is coming back online", async () => {
        cli.isInitialSyncComplete.mockReturnValue(false);

        const instance = await getRoomViewInstance();
        const onRoomViewUpdateMock = vi.fn();
        (instance as any).onRoomViewStoreUpdate = onRoomViewUpdateMock;

        act(() => {
            // As if a connectivity check happened (we are still offline)
            defaultDispatcher.dispatch({ action: "MatrixActions.sync" }, true);
            // ...so it still should not force a reload
            expect(onRoomViewUpdateMock).not.toHaveBeenCalledWith(true);
        });

        act(() => {
            // set us to online again
            cli.isInitialSyncComplete.mockReturnValue(true);
            defaultDispatcher.dispatch({ action: "MatrixActions.sync" }, true);
        });

        // It should now force a reload
        expect(onRoomViewUpdateMock).toHaveBeenCalledWith(true);
    });

    describe("handles Action.ComposerInsert", () => {
        it("redispatches an empty composerType with the current state", async () => {
            await mountRoomView();
            const promise = untilDispatch((payload) => {
                try {
                    expect(payload).toEqual({
                        action: Action.ComposerInsert,
                        text: "Hello world",
                        timelineRenderingType: TimelineRenderingType.Room,
                        composerType: ComposerType.Send,
                    });
                } catch {
                    return false;
                }
                return true;
            }, defaultDispatcher);
            defaultDispatcher.dispatch({
                action: Action.ComposerInsert,
                text: "Hello world",
                timelineRenderingType: TimelineRenderingType.Room,
            } satisfies ComposerInsertPayload);
            await promise;
        });
        it("ignores payloads with a timelineRenderingType != TimelineRenderingType.Thread", async () => {
            await mountRoomView();
            const promise = untilDispatch(
                (payload) => {
                    try {
                        expect(payload).toStrictEqual({
                            action: Action.ComposerInsert,
                            text: "Hello world",
                            timelineRenderingType: TimelineRenderingType.Thread,
                            composerType: ComposerType.Send,
                        });
                    } catch {
                        return false;
                    }
                    return true;
                },
                defaultDispatcher,
                500,
            );
            defaultDispatcher.dispatch({
                action: Action.ComposerInsert,
                text: "Hello world",
                composerType: ComposerType.Send,
                timelineRenderingType: TimelineRenderingType.Room,
                viaTest: true,
            } satisfies ComposerInsertPayload);
            await expect(promise).rejects.toThrow();
        });
    });

    it("should handle Action.ViewUser", async () => {
        await mountRoomView();
        vi.spyOn(stores.rightPanelStore, "setCards");
        const member = new User("@user:server");
        defaultDispatcher.dispatch(
            {
                action: Action.ViewUser,
                member,
            },
            true,
        );
        expect(stores.rightPanelStore.setCards).toHaveBeenCalledWith([
            { phase: RightPanelPhases.RoomSummary },
            { phase: RightPanelPhases.MemberList },
            { phase: RightPanelPhases.MemberInfo, state: { member } },
        ]);
    });

    it("should handle Action.ViewUser with push", async () => {
        await mountRoomView();
        vi.spyOn(stores.rightPanelStore, "pushCard");
        const member = new User("@user:server");
        defaultDispatcher.dispatch(
            {
                action: Action.ViewUser,
                member,
                push: true,
            },
            true,
        );
        expect(stores.rightPanelStore.pushCard).toHaveBeenCalledWith({
            phase: RightPanelPhases.MemberInfo,
            state: { member },
        });
    });

    it("should handle Action.View3pidInvite", async () => {
        await mountRoomView();
        vi.spyOn(stores.rightPanelStore, "showOrHidePhase");
        defaultDispatcher.dispatch(
            {
                action: Action.View3pidInvite,
            },
            true,
        );
        expect(stores.rightPanelStore.showOrHidePhase).toHaveBeenCalledWith("MemberList");
    });

    describe("when there is a RoomView", () => {
        const widget1Id = "widget1";
        const widget2Id = "widget2";
        const otherUserId = "@other:example.com";

        const addJitsiWidget = async (id: string, user: string, ts?: number): Promise<void> => {
            const widgetEvent = mkEvent({
                event: true,
                room: room.roomId,
                user,
                type: "im.vector.modular.widgets",
                content: {
                    id,
                    name: "Jitsi",
                    type: WidgetType.JITSI.preferred,
                    url: "https://example.com",
                },
                skey: id,
                ts,
            });
            await room.addLiveEvents([widgetEvent], { addToState: false });
            room.currentState.setStateEvents([widgetEvent]);
            cli.emit(RoomStateEvent.Events, widgetEvent, room.currentState, null);
            await flushPromises();
        };

        beforeEach(async () => {
            vi.spyOn(WidgetUtils, "setRoomWidget");
            const widgetStore = WidgetStore.instance;
            await setupAsyncStoreWithClient(widgetStore, cli);
            await getRoomViewInstance();
        });

        const itShouldNotRemoveTheLastWidget = (): void => {
            it("should not remove the last widget", (): void => {
                expect(WidgetUtils.setRoomWidget).not.toHaveBeenCalledWith(room.roomId, widget2Id);
            });
        };

        describe("and there is a Jitsi widget from another user", () => {
            beforeEach(async () => {
                await addJitsiWidget(widget1Id, otherUserId, 10_000);
            });

            describe("and the current user adds a Jitsi widget after 10s", () => {
                beforeEach(async () => {
                    await addJitsiWidget(widget2Id, cli.getSafeUserId(), 20_000);
                });

                it("the last Jitsi widget should be removed", () => {
                    expect(WidgetUtils.setRoomWidget).toHaveBeenCalledWith(cli, room.roomId, widget2Id);
                });
            });

            describe("and the current user adds a Jitsi widget after two minutes", () => {
                beforeEach(async () => {
                    await addJitsiWidget(widget2Id, cli.getSafeUserId(), 130_000);
                });

                itShouldNotRemoveTheLastWidget();
            });

            describe("and the current user adds a Jitsi widget without timestamp", () => {
                beforeEach(async () => {
                    await addJitsiWidget(widget2Id, cli.getSafeUserId());
                });

                itShouldNotRemoveTheLastWidget();
            });
        });

        describe("and there is a Jitsi widget from another user without timestamp", () => {
            beforeEach(async () => {
                await addJitsiWidget(widget1Id, otherUserId);
            });

            describe("and the current user adds a Jitsi widget", () => {
                beforeEach(async () => {
                    await addJitsiWidget(widget2Id, cli.getSafeUserId(), 10_000);
                });

                itShouldNotRemoveTheLastWidget();
            });
        });
    });

    it("should not change room when editing event in a room displayed in module", async () => {
        const room2 = new Room("!room2:example.org", cli, "@alice:example.org");
        rooms.set(room2.roomId, room2);
        room.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Join);
        room2.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Join);

        await mountRoomView();

        // Mock the spaceStore activeSpace and ModuleApi setup
        vi.spyOn(stores.spaceStore, "activeSpace", "get").mockReturnValue("space1");
        // Mock that room2 is displayed in a module
        ModuleApi.instance.extras.getVisibleRoomBySpaceKey("space1", () => [room2.roomId]);

        // Mock the roomViewStore method
        vi.spyOn(stores.roomViewStore, "isRoomDisplayedInModule").mockReturnValue(true);

        // Create an event in room2 to edit
        const eventInRoom2 = new MatrixEvent({
            type: "m.room.message",
            event_id: "$edit-event:example.org",
            room_id: room2.roomId,
            sender: "@alice:example.org",
            content: {
                body: "Original message",
                msgtype: "m.text",
            },
        });

        const dispatchSpy = vi.spyOn(defaultDispatcher, "dispatch");

        // Dispatch EditEvent for event in room2 (which is displayed in module)
        defaultDispatcher.dispatch({
            action: Action.EditEvent,
            event: eventInRoom2,
            timelineRenderingType: TimelineRenderingType.Room,
        });

        await flushPromises();

        // Should not dispatch ViewRoom action since room2 is displayed in module
        expect(dispatchSpy).not.toHaveBeenCalledWith(
            expect.objectContaining({
                action: Action.ViewRoom,
                room_id: room2.roomId,
            }),
        );
    });

    describe("with the new timeline", () => {
        beforeEach(() => {
            // Earlier describes leave SettingsStore.getValue spied with a narrow implementation
            // (this file deliberately avoids restoreAllMocks), which would hide the flag. Put the
            // real implementation back and layer the flag on top of it.
            if (vi.isMockFunction(SettingsStore.getValue)) vi.mocked(SettingsStore.getValue).mockRestore();
            const realGetValue = SettingsStore.getValue.bind(SettingsStore) as (...args: unknown[]) => unknown;
            vi.spyOn(SettingsStore, "getValue").mockImplementation(((name: string, ...rest: unknown[]) =>
                name === "feature_new_timeline" ? true : realGetValue(name, ...rest)) as typeof SettingsStore.getValue);
            room.getMyMembership = vi.fn().mockReturnValue(KnownMembership.Join);
            // The top-level beforeEach hides crypto, which leaves the room's encryption state
            // loading and neither timeline mounted; the timeline is the point here.
            vi.spyOn(cli, "getCrypto").mockReturnValue(crypto);
        });

        afterEach(() => {
            vi.mocked(SettingsStore.getValue).mockRestore();
        });

        it("mounts the new panel in place of the old timeline", async () => {
            await mountRoomView();

            expect(await screen.findByTestId("new-timeline-stub")).toBeInTheDocument();
            expect(document.querySelector(".mx_ScrollPanel")).toBeNull();
        });

        it("forwards the timeline's keyboard shortcuts to the new panel", async () => {
            const ref = createRef<RoomView>();
            await mountRoomView(ref);
            await screen.findByTestId("new-timeline-stub");
            const ev = new KeyboardEvent("keydown", { key: "PageUp" });

            ref.current!.handleScrollKey(ev);

            expect(newTimelinePanelHandle.handleScrollKey).toHaveBeenCalledWith(ev);
        });

        it("dismisses the read marker and jumps to the live end on escape", async () => {
            await mountRoomView();
            const stub = await screen.findByTestId("new-timeline-stub");

            fireEvent.keyDown(stub, { key: "Escape" });

            expect(newTimelinePanelHandle.forgetReadMarker).toHaveBeenCalled();
            expect(newTimelinePanelHandle.jumpToLiveTimeline).toHaveBeenCalled();
        });

        it("jumps to the oldest unread message on shift+page up", async () => {
            await mountRoomView();
            const stub = await screen.findByTestId("new-timeline-stub");

            fireEvent.keyDown(stub, { key: "PageUp", shiftKey: true });

            expect(newTimelinePanelHandle.jumpToReadMarker).toHaveBeenCalled();
        });

        it("passes a message asked for after opening to the new panel, and clears the scroll flag once told", async () => {
            const pinned = mkMessage({ room: room.roomId, user: "@alice:example.org", msg: "pinned", event: true });
            room.getUnfilteredTimelineSet().addLiveEvent(pinned, { addToState: false });
            await mountRoomView();
            await screen.findByTestId("new-timeline-stub");

            // As clicking a pinned message does.
            await act(() =>
                stores.roomViewStore.viewRoom({
                    action: Action.ViewRoom,
                    room_id: room.roomId,
                    event_id: pinned.getId(),
                    highlighted: true,
                    metricsTrigger: undefined,
                }),
            );
            await waitFor(() => expect(newTimelinePanelProps.current.highlightedEventId).toBe(pinned.getId()));
            expect(newTimelinePanelProps.current.eventScrollIntoView).toBe(true);

            // The panel reports the jump; RoomView clears the flag so the same message can be asked for again.
            await act(() => newTimelinePanelProps.current.onEventScrolledIntoView(pinned.getId()));

            await waitFor(() => expect(newTimelinePanelProps.current.eventScrollIntoView).toBe(false));
            expect(newTimelinePanelProps.current.highlightedEventId).toBe(pinned.getId());
        });

        describe("when a message is sent", () => {
            // The composer announces a send with a dispatch rather than by calling the timeline.
            const sendFrom = (timelineRenderingType: TimelineRenderingType): void => {
                defaultDispatcher.dispatch({ action: "scroll_to_bottom", timelineRenderingType }, true);
            };

            beforeEach(() => newTimelinePanelHandle.jumpToLiveTimeline.mockClear());

            it("scrolls the new timeline to the live end when the room composer sent it", async () => {
                await mountRoomView();
                await screen.findByTestId("new-timeline-stub");

                sendFrom(TimelineRenderingType.Room);

                expect(newTimelinePanelHandle.jumpToLiveTimeline).toHaveBeenCalledTimes(1);
            });

            it("leaves it alone when a thread composer sent it", async () => {
                await mountRoomView();
                await screen.findByTestId("new-timeline-stub");

                sendFrom(TimelineRenderingType.Thread);

                expect(newTimelinePanelHandle.jumpToLiveTimeline).not.toHaveBeenCalled();
            });
        });
    });
});
