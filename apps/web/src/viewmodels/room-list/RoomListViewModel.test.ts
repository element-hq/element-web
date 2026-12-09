/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import { KnownMembership, type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { waitFor } from "test-utils-rtl";
import {
    createTestClient,
    flushPromises,
    flushPromisesWithFakeTimers,
    mkStubRoom,
    stubClient,
    TestSDKContext,
} from "test-utils";

import { RoomListStoreV3Event } from "../../stores/room-list-v3/RoomListStoreV3";
import { FilterEnum } from "../../stores/room-list-v3/skip-list/filters";
import { type FilterId } from "@element-hq/web-shared-components";
import dispatcher from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { SDKContextClass } from "../../contexts/SDKContextClass";
import DMRoomMap from "../../utils/DMRoomMap";
import { RoomListViewModel } from "./RoomListViewModel";
import { PreviewRoomListItemViewModel } from "./PreviewRoomListItemViewModel";
import { type RoomViewStore } from "../../stores/RoomViewStore";
import { UPDATE_EVENT } from "../../stores/AsyncStore";
import { hasCreateRoomRights } from "./utils";
import { shouldShowComponent } from "../../customisations/helpers/UIComponents";
import { UIComponent } from "../../settings/UIFeature";
import { DefaultTagID } from "../../stores/room-list-v3/skip-list/tag";
import SettingsStore from "../../settings/SettingsStore";
import { SettingLevel } from "../../settings/SettingLevel";
import { tagRoom } from "../../utils/room/tagRoom";
import { getSectionTagForRoom } from "../../utils/room/getSectionTagForRoom";
import { CHATS_TAG, CUSTOM_SECTION_TAG_PREFIX, type SectionExpansionState } from "../../stores/room-list-v3/section";
import { MetaSpace } from "../../stores/spaces";
import { RoomNotificationStateStore } from "../../stores/notifications/RoomNotificationStateStore";
import { type RoomNotificationState } from "../../stores/notifications/RoomNotificationState";

vi.mock("../../utils/room/tagRoom", () => ({
    tagRoom: vi.fn(),
}));

vi.mock("../../utils/room/getSectionTagForRoom", () => ({
    getSectionTagForRoom: vi.fn().mockReturnValue(null),
}));

vi.mock("../../customisations/helpers/UIComponents", () => ({
    shouldShowComponent: vi.fn().mockReturnValue(true),
}));

vi.mock("./utils", () => ({
    hasCreateRoomRights: vi.fn().mockReturnValue(false),
    hasAccessToOptionsMenu: vi.fn().mockReturnValue(true),
    hasAccessToNotificationMenu: vi.fn().mockReturnValue(true),
}));

describe("RoomListViewModel", () => {
    let matrixClient: MatrixClient;
    let sdkContext: TestSDKContext;
    let room1: Room;
    let room2: Room;
    let room3: Room;
    let viewModel: RoomListViewModel;
    // In-memory backing store for the persisted section expansion setting, reset each test so
    // collapse state does not leak between tests and writes round-trip synchronously.
    let sectionExpansionState: SectionExpansionState;
    // In-memory backing store for the persisted primary filter.
    let activeFilterSetting: FilterId | null;

    beforeEach(() => {
        matrixClient = createTestClient();

        sectionExpansionState = {};
        activeFilterSetting = null;
        const realGetValue = SettingsStore.getValue.bind(SettingsStore);
        vi.spyOn(SettingsStore, "getValue").mockImplementation((setting, roomId, excludeDefault) => {
            if (setting === "RoomList.SectionExpansionState") return sectionExpansionState;
            if (setting === "RoomList.activeFilter") return activeFilterSetting;
            return realGetValue(setting, roomId, excludeDefault);
        });
        const realSetValue = SettingsStore.setValue.bind(SettingsStore);
        vi.spyOn(SettingsStore, "setValue").mockImplementation(async (setting, roomId, level, value) => {
            if (setting === "RoomList.SectionExpansionState") {
                sectionExpansionState = value as SectionExpansionState;
                return;
            }
            if (setting === "RoomList.activeFilter") {
                activeFilterSetting = value as FilterId | null;
                return;
            }
            return realSetValue(setting, roomId, level, value);
        });
        sdkContext = new TestSDKContext();
        sdkContext._client = matrixClient;
        room1 = mkStubRoom("!room1:server", "Room 1", matrixClient);
        room2 = mkStubRoom("!room2:server", "Room 2", matrixClient);
        room3 = mkStubRoom("!room3:server", "Room 3", matrixClient);

        // Setup DMRoomMap
        const dmRoomMap = {
            getUserIdForRoomId: vi.fn().mockReturnValue(null),
        } as unknown as DMRoomMap;
        DMRoomMap.setShared(dmRoomMap);

        vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
            spaceId: "home",
            sections: [{ tag: CHATS_TAG, rooms: [room1, room2, room3] }],
        });

        vi.spyOn(sdkContext.roomListStore, "isLoadingRooms", "get").mockReturnValue(false);
        vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(null);
        vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue(null);

        vi.mocked(hasCreateRoomRights).mockReturnValue(false);
    });

    beforeAll(() => {
        // The global RoomViewStore lives for the whole file, so create it before any test runs rather than
        // have it look like one which a test made and never tore down.
        SDKContextClass.instance.constructEagerStores();
    });

    afterEach(() => {
        viewModel?.dispose();
        RoomNotificationStateStore.instance.clearRoomStates();
        vi.restoreAllMocks();
    });

    describe("Initialization", () => {
        it("should initialize with correct snapshot", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            const snapshot = viewModel.getSnapshot();
            expect(snapshot.sections[0].roomIds).toEqual(["!room1:server", "!room2:server", "!room3:server"]);
            expect(snapshot.isRoomListEmpty).toBe(false);
            expect(snapshot.isLoadingRooms).toBe(false);
            expect(snapshot.roomListState.spaceId).toBe("home");
            expect(snapshot.filterIds.length).toBeGreaterThan(0);
            expect(snapshot.activeFilterId).toBeUndefined();
        });

        it("should initialize with empty room list", () => {
            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "home",
                sections: [{ tag: CHATS_TAG, rooms: [] }],
            });

            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            expect(viewModel.getSnapshot().sections).toEqual([]);
            expect(viewModel.getSnapshot().isRoomListEmpty).toBe(true);
            expect(viewModel.getSnapshot().isFlatList).toBe(true);
        });

        it.each([true, false])("should set canCreateRoom and canStartChat based on user rights (%s)", (rights) => {
            vi.mocked(hasCreateRoomRights).mockReturnValue(rights);
            vi.mocked(shouldShowComponent).mockReturnValue(rights);
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            expect(viewModel.getSnapshot().canCreateRoom).toBe(rights);
            expect(viewModel.getSnapshot().canStartChat).toBe(rights);
            expect(shouldShowComponent).toHaveBeenCalledWith(UIComponent.CreateDM);
        });
    });

    describe("Room list updates", () => {
        it("should update room list when ListsUpdate event fires", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            const newRoom = mkStubRoom("!room4:server", "Room 4", matrixClient);
            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "home",
                sections: [{ tag: CHATS_TAG, rooms: [room1, room2, room3, newRoom] }],
            });

            sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

            expect(viewModel.getSnapshot().sections[0].roomIds).toEqual([
                "!room1:server",
                "!room2:server",
                "!room3:server",
                "!room4:server",
            ]);
        });

        it("should update loading state when ListsLoaded event fires", () => {
            vi.spyOn(sdkContext.roomListStore, "isLoadingRooms", "get").mockReturnValue(true);
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            expect(viewModel.getSnapshot().isLoadingRooms).toBe(true);

            sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsLoaded);

            expect(viewModel.getSnapshot().isLoadingRooms).toBe(false);
        });

        // This test ensures that the room list item vms are preserved when the room list is changing
        it("should keep existing view model when ListsUpdate event fires", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            // Create view model for room1
            const room1VM = viewModel.getRoomItemViewModel("!room1:server");
            expect(room1VM).toBeDefined();

            sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

            // View model should be still valid
            expect(room1VM!.isDisposed).toBe(false);
        });
    });

    describe("Space switching", () => {
        it("should update room list when space changes", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            const spaceRoomList = [room1, room2];

            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "!space:server",
                sections: [{ tag: CHATS_TAG, rooms: spaceRoomList }],
            });

            vi.spyOn(sdkContext.spaceStore, "getLastSelectedRoomIdForSpace").mockReturnValue("!room1:server");

            sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

            expect(viewModel.getSnapshot().roomListState.spaceId).toBe("!space:server");
            expect(viewModel.getSnapshot().sections[0].roomIds).toEqual(["!room1:server", "!room2:server"]);
        });

        it("should clear view models when space changes", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            // Get view models for visible rooms
            const vm1 = viewModel.getRoomItemViewModel("!room1:server")!;
            const vm2 = viewModel.getRoomItemViewModel("!room2:server")!;

            const disposeSpy1 = vi.spyOn(vm1, "dispose");
            const disposeSpy2 = vi.spyOn(vm2, "dispose");

            // Change space
            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "!space:server",
                sections: [{ tag: CHATS_TAG, rooms: [room3] }],
            });

            sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

            expect(disposeSpy1).toHaveBeenCalled();
            expect(disposeSpy2).toHaveBeenCalled();
        });

        it("should clear roomsMap when space changes and repopulate with new rooms", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            const newSpaceRoom = mkStubRoom("!spaceroom:server", "Space Room", matrixClient);

            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "!space:server",
                sections: [{ tag: CHATS_TAG, rooms: [newSpaceRoom] }],
            });
            vi.spyOn(sdkContext.spaceStore, "getLastSelectedRoomIdForSpace").mockReturnValue(null);

            sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

            // New space room should be accessible
            expect(() => viewModel.getRoomItemViewModel("!spaceroom:server")).not.toThrow();
            // Old rooms from the home space should not be accessible
            expect(viewModel.getRoomItemViewModel("!room1:server")).toBeUndefined();
        });
    });

    describe("Active room tracking", () => {
        it("should update active room index when room is selected", async () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue("!room2:server");

            dispatcher.dispatch({
                action: Action.ActiveRoomChanged,
                oldRoomId: "!room1:server",
                newRoomId: "!room2:server",
            });

            // Use setTimeout to allow the dispatcher callback to run
            await flushPromises();
            expect(viewModel.getSnapshot().roomListState.activeRoomIndex).toBe(1);
        });

        it("should return undefined active room index when no room is selected", async () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue(null);

            dispatcher.dispatch({
                action: Action.ActiveRoomChanged,
                oldRoomId: "!room1:server",
                newRoomId: null,
            });

            // Use setTimeout to allow the dispatcher callback to run
            await flushPromises();
            expect(viewModel.getSnapshot().roomListState.activeRoomIndex).toBeUndefined();
        });

        describe("Preview item", () => {
            const previewRoomId = "!preview:server";
            const roomViewStore = (): RoomViewStore => SDKContextClass.instance.roomViewStore;

            function createViewModel(): RoomListViewModel {
                return new RoomListViewModel({
                    client: matrixClient,
                    roomListStore: sdkContext.roomListStore,
                    spaceStore: SDKContextClass.instance.spaceStore,
                    roomViewStore: roomViewStore(),
                });
            }

            async function openRoom(roomId: string): Promise<void> {
                vi.spyOn(roomViewStore(), "getRoomId").mockReturnValue(roomId);
                dispatcher.dispatch({ action: Action.ActiveRoomChanged, oldRoomId: null, newRoomId: roomId });
                await flushPromises();
            }

            it("shows a room the user left first until another room is opened", async () => {
                const leftRoom = mkStubRoom(previewRoomId, "Left room", matrixClient);
                vi.mocked(leftRoom.getMyMembership).mockReturnValue(KnownMembership.Leave);
                vi.mocked(matrixClient.getRoom).mockImplementation((roomId) =>
                    roomId === previewRoomId ? leftRoom : null,
                );
                viewModel = createViewModel();

                await openRoom(previewRoomId);
                expect(viewModel.getSnapshot().sections[0].roomIds).toEqual([
                    previewRoomId,
                    "!room1:server",
                    "!room2:server",
                    "!room3:server",
                ]);
                expect(viewModel.roomIds[0]).toBe(previewRoomId);
                expect(viewModel.getSnapshot().roomListState.activeRoomIndex).toBe(0);
                const item = viewModel.getRoomItemViewModel(previewRoomId);
                expect(item).toBeInstanceOf(PreviewRoomListItemViewModel);
                expect(item?.getSnapshot().name).toBe("Left room");

                await openRoom("!room2:server");
                expect(viewModel.getSnapshot().sections[0].roomIds).not.toContain(previewRoomId);
                expect(viewModel.getSnapshot().roomListState.activeRoomIndex).toBe(1);
            });

            it("counts the preview item when scrolling to a room and to unread activity", async () => {
                stubClient();
                const leftRoom = mkStubRoom(previewRoomId, "Left room", matrixClient);
                vi.mocked(leftRoom.getMyMembership).mockReturnValue(KnownMembership.Leave);
                vi.mocked(matrixClient.getRoom).mockImplementation((roomId) =>
                    roomId === previewRoomId ? leftRoom : null,
                );
                viewModel = createViewModel();
                const scrollSpy = vi.fn();
                viewModel.setScrollToIndex(scrollSpy);
                await openRoom(previewRoomId);

                // Entry space: [preview(0), room1(1), room2(2), room3(3)]
                dispatcher.dispatch({
                    action: Action.ViewRoom,
                    room_id: "!room2:server",
                    show_room_tile: true,
                    metricsTrigger: undefined,
                });
                await waitFor(() => expect(scrollSpy).toHaveBeenCalledWith(2));

                // room3 is the first row below the fold
                vi.spyOn(RoomNotificationStateStore.instance, "getRoomState").mockImplementation(
                    (room) => ({ hasUnreadCount: room === room3 }) as unknown as RoomNotificationState,
                );
                viewModel.updateVisibleFold(2);
                expect(viewModel.getSnapshot().toast).toBe("unread_activity");
                viewModel.scrollToUnreadActivity();
                expect(scrollSpy).toHaveBeenLastCalledWith(3);

                // Alt+ArrowDown moves from the preview room to the next room
                const dispatchSpy = vi.spyOn(dispatcher, "dispatch");
                dispatcher.dispatch({ action: Action.ViewRoomDelta, delta: 1, unread: false });
                dispatchSpy.mockImplementation(() => {});
                await flushPromises();
                expect(dispatchSpy).toHaveBeenCalledWith(
                    expect.objectContaining({ action: Action.ViewRoom, room_id: "!room1:server" }),
                );
            });

            it("shows a room from its summary until it enters the room list", async () => {
                // The client doesn't know the room, so RoomView gets its summary
                vi.mocked(matrixClient.getRoom).mockReturnValue(null);
                viewModel = createViewModel();
                await openRoom(previewRoomId);
                expect(viewModel.getSnapshot().sections[0].roomIds).not.toContain(previewRoomId);

                // The summary arrives after the room has been opened
                vi.spyOn(roomViewStore(), "getRoomSummary").mockReturnValue({
                    room_id: previewRoomId,
                    name: "Knock room",
                    membership: KnownMembership.Leave,
                    num_joined_members: 1,
                    world_readable: false,
                    guest_can_join: false,
                });
                roomViewStore().emit(UPDATE_EVENT);
                expect(viewModel.getSnapshot().sections[0].roomIds[0]).toBe(previewRoomId);
                expect(viewModel.getRoomItemViewModel(previewRoomId)?.getSnapshot().name).toBe("Knock room");

                // The placeholder room has the same pending event ordering as the client's rooms,
                // so the unread checks below the fold can read its pending events
                expect(() => (viewModel as any).previewRoom.getPendingEvents()).not.toThrow();

                // The user has knocked, so the room is now in the room list
                const sectionsBeforeKnock = viewModel.getSnapshot().sections;
                const knockRoom = mkStubRoom(previewRoomId, "Knock room", matrixClient);
                vi.mocked(knockRoom.getMyMembership).mockReturnValue(KnownMembership.Knock);
                vi.mocked(matrixClient.getRoom).mockReturnValue(knockRoom);
                vi.mocked(sdkContext.roomListStore.getSortedRoomsInActiveSpace).mockReturnValue({
                    spaceId: "home",
                    sections: [{ tag: CHATS_TAG, rooms: [knockRoom, room1, room2, room3] }],
                });
                sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);
                expect(viewModel.getSnapshot().sections[0].roomIds).toEqual([
                    previewRoomId,
                    "!room1:server",
                    "!room2:server",
                    "!room3:server",
                ]);
                expect(viewModel.getRoomItemViewModel(previewRoomId)).not.toBeInstanceOf(PreviewRoomListItemViewModel);
                // The room ids are the same, but the sections must change so the view fetches the new item
                expect(viewModel.getSnapshot().sections).not.toBe(sectionsBeforeKnock);
            });

            it("doesn't show a joined room", async () => {
                const joinedRoom = mkStubRoom(previewRoomId, "Joined room", matrixClient);
                vi.mocked(matrixClient.getRoom).mockReturnValue(joinedRoom);
                vi.spyOn(roomViewStore(), "getRoomSummary").mockReturnValue({
                    room_id: previewRoomId,
                    membership: KnownMembership.Join,
                    num_joined_members: 1,
                    world_readable: false,
                    guest_can_join: false,
                });
                viewModel = createViewModel();

                await openRoom(previewRoomId);
                expect(viewModel.getSnapshot().sections[0].roomIds).not.toContain(previewRoomId);
                expect(viewModel.getRoomItemViewModel(previewRoomId)).toBeUndefined();
            });
        });
    });

    describe("Sticky room behavior", () => {
        it("should keep selected room at same index when room list updates", async () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            // Select room at index 1
            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue("!room2:server");
            dispatcher.dispatch({
                action: Action.ActiveRoomChanged,
                newRoomId: "!room2:server",
            });

            await flushPromises();
            expect(viewModel.getSnapshot().roomListState.activeRoomIndex).toBe(1);

            // Simulate room list update that would move room2 to front
            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "home",
                sections: [{ tag: CHATS_TAG, rooms: [room2, room1, room3] }], // room2 moved to front
            });

            sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

            // Active room should still be at index 1 (sticky behavior)
            expect(viewModel.getSnapshot().roomListState.activeRoomIndex).toBe(1);
            expect(viewModel.getSnapshot().sections[0].roomIds[1]).toBe("!room2:server");
        });

        it("should not apply sticky behavior when user changes rooms", async () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            // Select room at index 1
            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue("!room2:server");
            dispatcher.dispatch({
                action: Action.ActiveRoomChanged,
                newRoomId: "!room2:server",
            });

            await flushPromises();

            // User switches to room3
            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue("!room3:server");
            dispatcher.dispatch({
                action: Action.ActiveRoomChanged,
                oldRoomId: "!room2:server",
                newRoomId: "!room3:server",
            });

            await flushPromises();
            expect(viewModel.getSnapshot().roomListState.activeRoomIndex).toBe(2);
        });
    });

    describe("Filters", () => {
        it("should toggle filter on", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            expect(viewModel.getSnapshot().activeFilterId).toBeUndefined();

            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "home",
                sections: [{ tag: CHATS_TAG, rooms: [room1] }],
                filterKeys: [FilterEnum.UnreadFilter],
            });

            viewModel.onToggleFilter("unread");

            expect(viewModel.getSnapshot().activeFilterId).toBe("unread");
            expect(viewModel.getSnapshot().sections[0].roomIds).toEqual(["!room1:server"]);
        });

        it("should toggle filter off", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            // Turn filter on
            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "home",
                sections: [{ tag: CHATS_TAG, rooms: [room1] }],
                filterKeys: [FilterEnum.UnreadFilter],
            });
            viewModel.onToggleFilter("unread");

            expect(viewModel.getSnapshot().activeFilterId).toBe("unread");

            // Turn filter off
            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "home",
                sections: [{ tag: CHATS_TAG, rooms: [room1, room2, room3] }],
            });
            viewModel.onToggleFilter("unread");

            expect(viewModel.getSnapshot().activeFilterId).toBeUndefined();
            expect(viewModel.getSnapshot().sections[0].roomIds).toEqual([
                "!room1:server",
                "!room2:server",
                "!room3:server",
            ]);
        });

        it("should persist the active filter at the device level", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                roomListStore: sdkContext.roomListStore,
                spaceStore: SDKContextClass.instance.spaceStore,
                roomViewStore: SDKContextClass.instance.roomViewStore,
            });

            viewModel.onToggleFilter("unread");
            expect(SettingsStore.setValue).toHaveBeenCalledWith(
                "RoomList.activeFilter",
                null,
                SettingLevel.DEVICE,
                "unread",
            );
            expect(activeFilterSetting).toBe("unread");

            // Toggling the filter off forgets it
            viewModel.onToggleFilter("unread");
            expect(SettingsStore.setValue).toHaveBeenLastCalledWith(
                "RoomList.activeFilter",
                null,
                SettingLevel.DEVICE,
                null,
            );
            expect(activeFilterSetting).toBeNull();
        });

        it("should restore the persisted filter on creation", () => {
            activeFilterSetting = "unread";
            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "home",
                sections: [{ tag: CHATS_TAG, rooms: [room1] }],
                filterKeys: [FilterEnum.UnreadFilter],
            });

            viewModel = new RoomListViewModel({
                client: matrixClient,
                roomListStore: sdkContext.roomListStore,
                spaceStore: SDKContextClass.instance.spaceStore,
                roomViewStore: SDKContextClass.instance.roomViewStore,
            });

            expect(sdkContext.roomListStore.getSortedRoomsInActiveSpace).toHaveBeenCalledWith([
                FilterEnum.UnreadFilter,
            ]);
            const snapshot = viewModel.getSnapshot();
            expect(snapshot.activeFilterId).toBe("unread");
            expect(snapshot.roomListState.filterKeys).toEqual([String(FilterEnum.UnreadFilter)]);
            expect(snapshot.sections[0].roomIds).toEqual(["!room1:server"]);

            // Toggling the restored filter turns it off rather than on again
            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "home",
                sections: [{ tag: CHATS_TAG, rooms: [room1, room2, room3] }],
            });
            viewModel.onToggleFilter("unread");
            expect(viewModel.getSnapshot().activeFilterId).toBeUndefined();
            expect(activeFilterSetting).toBeNull();
        });

        describe("Section-only filters (RoomList.showSections)", () => {
            function mockShowSections(showSections: boolean): void {
                vi.spyOn(SettingsStore, "getValue").mockImplementation((setting) => {
                    if (setting === "RoomList.showSections") return showSections;
                    if (setting === "RoomList.CustomSectionData") return {};
                    if (setting === "RoomList.OrderedCustomSections") return [];
                    if (setting === "RoomList.SectionExpansionState") return {};
                    if (setting === "RoomList.activeFilter") return activeFilterSetting;
                    return undefined as any;
                });
            }

            it("ignores a persisted filter that is hidden while sections are enabled", () => {
                activeFilterSetting = "favourite";
                mockShowSections(true);
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    roomListStore: sdkContext.roomListStore,
                    roomViewStore: sdkContext.roomViewStore,
                    spaceStore: sdkContext.spaceStore,
                });

                expect(sdkContext.roomListStore.getSortedRoomsInActiveSpace).toHaveBeenCalledWith(undefined);
                expect(viewModel.getSnapshot().activeFilterId).toBeUndefined();
            });

            it("restores a persisted section-only filter while sections are disabled", () => {
                activeFilterSetting = "favourite";
                mockShowSections(false);
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    roomListStore: sdkContext.roomListStore,
                    roomViewStore: sdkContext.roomViewStore,
                    spaceStore: sdkContext.spaceStore,
                });

                expect(sdkContext.roomListStore.getSortedRoomsInActiveSpace).toHaveBeenCalledWith([
                    FilterEnum.FavouriteFilter,
                ]);
                expect(viewModel.getSnapshot().activeFilterId).toBe("favourite");
            });

            it("hides the Favourites, Low Priority and Invites filters when sections are enabled", () => {
                mockShowSections(true);
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    roomViewStore: sdkContext.roomViewStore,
                    spaceStore: sdkContext.spaceStore,
                    roomListStore: sdkContext.roomListStore,
                });

                const { filterIds } = viewModel.getSnapshot();
                expect(filterIds).not.toContain("favourite");
                expect(filterIds).not.toContain("low_priority");
                expect(filterIds).not.toContain("invites");
            });

            it("shows the Favourites, Low Priority and Invites filters when sections are disabled", () => {
                mockShowSections(false);
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    roomViewStore: sdkContext.roomViewStore,
                    spaceStore: sdkContext.spaceStore,
                    roomListStore: sdkContext.roomListStore,
                });

                const { filterIds } = viewModel.getSnapshot();
                expect(filterIds).toContain("favourite");
                expect(filterIds).toContain("low_priority");
                expect(filterIds).toContain("invites");
            });

            it("recomputes the filters and clears the active filter when the setting changes", () => {
                let showSections = false;
                let watchCallback: () => void = () => {};
                vi.spyOn(SettingsStore, "getValue").mockImplementation((setting) => {
                    if (setting === "RoomList.showSections") return showSections;
                    if (setting === "RoomList.CustomSectionData") return {};
                    if (setting === "RoomList.OrderedCustomSections") return [];
                    if (setting === "RoomList.SectionExpansionState") return {};
                    return undefined as any;
                });
                vi.spyOn(SettingsStore, "watchSetting").mockImplementation((setting, _room, callback) => {
                    if (setting === "RoomList.showSections") watchCallback = callback as () => void;
                    return "watcher-id";
                });

                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    roomViewStore: sdkContext.roomViewStore,
                    spaceStore: sdkContext.spaceStore,
                    roomListStore: sdkContext.roomListStore,
                });
                expect(viewModel.getSnapshot().filterIds).toContain("favourite");

                // Activate the Favourites filter
                vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                    spaceId: "home",
                    sections: [{ tag: CHATS_TAG, rooms: [room1] }],
                    filterKeys: [FilterEnum.FavouriteFilter],
                });
                viewModel.onToggleFilter("favourite");
                expect(viewModel.getSnapshot().activeFilterId).toBe("favourite");

                // Enabling sections hides the Favourites filter and resets the active filter
                showSections = true;
                vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                    spaceId: "home",
                    sections: [{ tag: CHATS_TAG, rooms: [room1, room2, room3] }],
                });
                watchCallback();

                const snapshot = viewModel.getSnapshot();
                expect(snapshot.filterIds).not.toContain("favourite");
                expect(snapshot.filterIds).not.toContain("low_priority");
                expect(snapshot.activeFilterId).toBeUndefined();
                expect(SettingsStore.setValue).toHaveBeenLastCalledWith(
                    "RoomList.activeFilter",
                    null,
                    SettingLevel.DEVICE,
                    null,
                );
            });
        });
    });

    describe("Room item view models", () => {
        it("should create room item view model on demand", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            const itemViewModel = viewModel.getRoomItemViewModel("!room1:server");

            expect(itemViewModel).toBeDefined();
            expect(itemViewModel!.getSnapshot().room).toBe(room1);
        });

        it("should reuse existing room item view model", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            const itemViewModel1 = viewModel.getRoomItemViewModel("!room1:server");
            const itemViewModel2 = viewModel.getRoomItemViewModel("!room1:server");

            expect(itemViewModel1).toBe(itemViewModel2);
        });

        it("should return undefined for non-existent room", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            expect(viewModel.getRoomItemViewModel("!nonexistent:server")).toBeUndefined();
        });

        it("should not throw when requesting view model for a room removed from the list but still in roomsMap", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            // Normal list update removes room2 from the list
            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "home",
                sections: [{ tag: CHATS_TAG, rooms: [room1, room3] }],
            });

            sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

            expect(() => viewModel.getRoomItemViewModel("!room2:server")).not.toThrow();
        });

        it("should return undefined for a room from old space after space change", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            const spaceRoom = mkStubRoom("!newroom:server", "New Room", matrixClient);

            // Space change: new space only has spaceRoom
            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "!space:server",
                sections: [{ tag: CHATS_TAG, rooms: [spaceRoom] }],
            });
            vi.spyOn(sdkContext.spaceStore, "getLastSelectedRoomIdForSpace").mockReturnValue(null);

            sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

            expect(viewModel.getRoomItemViewModel("!room1:server")).toBeUndefined();
        });

        it("should recover when roomsMap is stale but roomsResult has the room", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            // Manually clear roomsMap to simulate stale cache, but keep roomsResult intact
            (viewModel as any).roomsMap.clear();

            // getRoomItemViewModel should retry by re-populating roomsMap from roomsResult
            expect(() => viewModel.getRoomItemViewModel("!room1:server")).not.toThrow();
        });

        it("should dispose view models for rooms no longer visible", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            const vm1 = viewModel.getRoomItemViewModel("!room1:server")!;
            const vm2 = viewModel.getRoomItemViewModel("!room2:server")!;
            const vm3 = viewModel.getRoomItemViewModel("!room3:server")!;

            const disposeSpy1 = vi.spyOn(vm1, "dispose");
            const disposeSpy3 = vi.spyOn(vm3, "dispose");

            // Update to show only middle room (index 1)
            viewModel.updateVisibleRooms(1, 2);

            expect(disposeSpy1).toHaveBeenCalled();
            expect(disposeSpy3).toHaveBeenCalled();

            // vm2 should still exist
            const vm2Again = viewModel.getRoomItemViewModel("!room2:server");
            expect(vm2Again).toBe(vm2);
        });
    });

    describe("Room creation", () => {
        it("should dispatch CreateChat action when createChatRoom is called", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            const dispatchSpy = vi.spyOn(dispatcher, "fire").mockImplementation(() => {});

            viewModel.createChatRoom();

            expect(dispatchSpy).toHaveBeenCalledWith(Action.CreateChat);
        });

        it("should dispatch CreateRoom action without parent space", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            const dispatchSpy = vi.spyOn(dispatcher, "dispatch").mockImplementation(() => {});

            viewModel.createRoom();

            expect(dispatchSpy).toHaveBeenCalledWith({
                action: Action.CreateRoom,
            });
        });

        it("should dispatch CreateRoom action with parent space", () => {
            const spaceRoom = mkStubRoom("!space:server", "Space", matrixClient);
            vi.spyOn(sdkContext.spaceStore, "activeSpaceRoom", "get").mockReturnValue(spaceRoom);

            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            const dispatchSpy = vi.spyOn(dispatcher, "dispatch").mockImplementation(() => {});

            viewModel.createRoom();

            expect(dispatchSpy).toHaveBeenCalledWith({
                action: Action.CreateRoom,
                parent_space: spaceRoom,
            });
        });
    });

    describe("Keyboard navigation (ViewRoomDelta)", () => {
        beforeEach(() => {
            // stubClient sets up MatrixClientPeg which is needed when ViewRoom action is dispatched
            stubClient();
        });

        it("should navigate to next room when delta is 1", async () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue("!room1:server");

            const dispatchSpy = vi.spyOn(dispatcher, "dispatch");

            dispatcher.dispatch({
                action: Action.ViewRoomDelta,
                delta: 1,
                unread: false,
            });
            dispatchSpy.mockImplementation(() => {});

            await flushPromises();

            expect(dispatchSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: Action.ViewRoom,
                    room_id: "!room2:server",
                }),
            );
        });

        it("should navigate to previous room when delta is -1", async () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue("!room2:server");

            const dispatchSpy = vi.spyOn(dispatcher, "dispatch");

            dispatcher.dispatch({
                action: Action.ViewRoomDelta,
                delta: -1,
                unread: false,
            });
            dispatchSpy.mockImplementation(() => {});

            await flushPromises();

            expect(dispatchSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: Action.ViewRoom,
                    room_id: "!room1:server",
                }),
            );
        });

        it("should wrap around to last room when navigating backwards from first room", async () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue("!room1:server");

            const dispatchSpy = vi.spyOn(dispatcher, "dispatch");

            dispatcher.dispatch({
                action: Action.ViewRoomDelta,
                delta: -1,
                unread: false,
            });
            dispatchSpy.mockImplementation(() => {});

            await flushPromises();

            expect(dispatchSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: Action.ViewRoom,
                    room_id: "!room3:server",
                }),
            );
        });

        it("should not navigate when current room is not found", async () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue("!unknown:server");

            const dispatchSpy = vi.spyOn(dispatcher, "dispatch");
            dispatchSpy.mockClear();

            dispatcher.dispatch({
                action: Action.ViewRoomDelta,
                delta: 1,
                unread: false,
            });
            dispatchSpy.mockImplementation(() => {});

            await flushPromises();

            // Should not dispatch ViewRoom since current room wasn't found
            expect(dispatchSpy).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    action: Action.ViewRoom,
                }),
            );
        });

        it("should navigate to the first room when no room is selected and delta is 1", async () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue(null);

            const dispatchSpy = vi.spyOn(dispatcher, "dispatch");
            dispatchSpy.mockClear();

            dispatcher.dispatch({
                action: Action.ViewRoomDelta,
                delta: 1,
                unread: false,
            });
            dispatchSpy.mockImplementation(() => {});

            await waitFor(() =>
                expect(dispatchSpy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        action: Action.ViewRoom,
                        room_id: "!room1:server",
                    }),
                ),
            );
        });

        it("should navigate to the last room when no room is selected and delta is -1", async () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue(null);

            const dispatchSpy = vi.spyOn(dispatcher, "dispatch");

            dispatcher.dispatch({
                action: Action.ViewRoomDelta,
                delta: -1,
                unread: false,
            });

            await waitFor(() =>
                expect(dispatchSpy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        action: Action.ViewRoom,
                        room_id: "!room3:server",
                    }),
                ),
            );
        });

        it("should navigate to the first unread room when no room is selected", async () => {
            vi.spyOn(RoomNotificationStateStore.instance, "getRoomState").mockImplementation(
                (room) =>
                    ({
                        isUnread: room.roomId === "!room2:server",
                        on: vi.fn(),
                        off: vi.fn(),
                    }) as unknown as RoomNotificationState,
            );

            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue(null);

            const dispatchSpy = vi.spyOn(dispatcher, "dispatch");

            dispatcher.dispatch({
                action: Action.ViewRoomDelta,
                delta: 1,
                unread: true,
            });

            await waitFor(() =>
                expect(dispatchSpy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        action: Action.ViewRoom,
                        room_id: "!room2:server",
                    }),
                ),
            );
        });
    });

    describe("Cleanup", () => {
        beforeEach(() => {
            vi.useFakeTimers();
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it("should dispose all room item view models on dispose", () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });

            const vm1 = viewModel.getRoomItemViewModel("!room1:server")!;
            const vm2 = viewModel.getRoomItemViewModel("!room2:server")!;

            const disposeSpy1 = vi.spyOn(vm1, "dispose");
            const disposeSpy2 = vi.spyOn(vm2, "dispose");

            viewModel.dispose();

            expect(disposeSpy1).toHaveBeenCalled();
            expect(disposeSpy2).toHaveBeenCalled();
        });

        describe("Toast", () => {
            it("should show toast when SectionCreated event fires", () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });
                sdkContext.roomListStore.emit(RoomListStoreV3Event.SectionCreated);
                expect(viewModel.getSnapshot().toast).toBe("section_created");
            });

            it("should show toast when RoomTagged event fires", () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });
                sdkContext.roomListStore.emit(RoomListStoreV3Event.RoomTagged);
                expect(viewModel.getSnapshot().toast).toBe("chat_moved");
            });

            it("should clear toast when closeToast is called", () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                sdkContext.roomListStore.emit(RoomListStoreV3Event.SectionCreated);
                expect(viewModel.getSnapshot().toast).toBe("section_created");

                viewModel.closeToast();
                expect(viewModel.getSnapshot().toast).toBeUndefined();
            });

            it("should auto-close toast after 15 seconds", () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                sdkContext.roomListStore.emit(RoomListStoreV3Event.SectionCreated);
                expect(viewModel.getSnapshot().toast).toBe("section_created");

                vi.advanceTimersByTime(15 * 1000);
                expect(viewModel.getSnapshot().toast).toBeUndefined();
            });

            it("should reset the auto-close timer when a new section is created", () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                sdkContext.roomListStore.emit(RoomListStoreV3Event.SectionCreated);
                vi.advanceTimersByTime(10 * 1000);

                // Second section created — resets the timer
                sdkContext.roomListStore.emit(RoomListStoreV3Event.SectionCreated);
                vi.advanceTimersByTime(10 * 1000);

                // Toast should still be visible (only 10s since last emit)
                expect(viewModel.getSnapshot().toast).toBe("section_created");

                vi.advanceTimersByTime(5 * 1000);
                expect(viewModel.getSnapshot().toast).toBeUndefined();
            });

            /** Make only `room3` report an unread count, so it is the unread room below the fold. */
            const mockRoom3Unread = (): void => {
                vi.spyOn(RoomNotificationStateStore.instance, "getRoomState").mockImplementation(
                    (room) => ({ hasUnreadCount: room === room3 }) as unknown as RoomNotificationState,
                );
            };

            it("should show the unread-activity toast when an unread room is below the fold", () => {
                mockRoom3Unread();
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                // room1/room2 visible, room3 (unread) scrolled below the fold.
                viewModel.updateVisibleFold(1);

                expect(viewModel.getSnapshot().toast).toBe("unread_activity");
            });

            it("should prefer the event toast over the unread-activity toast, restoring it on auto-close", () => {
                mockRoom3Unread();
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });
                viewModel.updateVisibleFold(1);
                expect(viewModel.getSnapshot().toast).toBe("unread_activity");

                // A transient event toast takes precedence over the persistent unread-activity toast…
                sdkContext.roomListStore.emit(RoomListStoreV3Event.RoomTagged);
                expect(viewModel.getSnapshot().toast).toBe("chat_moved");

                // …and once it auto-dismisses, the unread-activity toast returns.
                vi.advanceTimersByTime(15 * 1000);
                expect(viewModel.getSnapshot().toast).toBe("unread_activity");
            });
        });

        describe("Sections", () => {
            let favRoom1: Room;
            let favRoom2: Room;
            let lowPriorityRoom: Room;
            let regularRoom1: Room;
            let regularRoom2: Room;

            beforeEach(() => {
                favRoom1 = mkStubRoom("!fav1:server", "Fav 1", matrixClient);
                favRoom2 = mkStubRoom("!fav2:server", "Fav 2", matrixClient);
                lowPriorityRoom = mkStubRoom("!low1:server", "Low 1", matrixClient);
                regularRoom1 = mkStubRoom("!reg1:server", "Reg 1", matrixClient);
                regularRoom2 = mkStubRoom("!reg2:server", "Reg 2", matrixClient);

                vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                    spaceId: "home",
                    sections: [
                        { tag: DefaultTagID.Favourite, rooms: [favRoom1, favRoom2] },
                        { tag: CHATS_TAG, rooms: [regularRoom1, regularRoom2] },
                        { tag: DefaultTagID.LowPriority, rooms: [lowPriorityRoom] },
                    ],
                });
            });

            it("should initialize with multiple sections", () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                const snapshot = viewModel.getSnapshot();
                expect(snapshot.sections).toHaveLength(3);
                expect(snapshot.sections[0].id).toBe(DefaultTagID.Favourite);
                expect(snapshot.sections[0].roomIds).toEqual(["!fav1:server", "!fav2:server"]);
                expect(snapshot.sections[1].id).toBe(CHATS_TAG);
                expect(snapshot.sections[1].roomIds).toEqual(["!reg1:server", "!reg2:server"]);
                expect(snapshot.sections[2].id).toBe(DefaultTagID.LowPriority);
                expect(snapshot.sections[2].roomIds).toEqual(["!low1:server"]);
            });

            it("should not be a flat list when multiple sections exist", () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                expect(viewModel.getSnapshot().isFlatList).toBe(false);
            });

            it("should be a flat list when only chats section has rooms", () => {
                vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                    spaceId: "home",
                    sections: [
                        { tag: DefaultTagID.Favourite, rooms: [] },
                        { tag: CHATS_TAG, rooms: [regularRoom1] },
                        { tag: DefaultTagID.LowPriority, rooms: [] },
                    ],
                });

                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                expect(viewModel.getSnapshot().isFlatList).toBe(true);
                expect(viewModel.getSnapshot().sections).toHaveLength(1);
                expect(viewModel.getSnapshot().sections[0].id).toBe(CHATS_TAG);
            });

            it("should be a flat list when the room list is empty", () => {
                vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                    spaceId: "home",
                    sections: [
                        { tag: DefaultTagID.Favourite, rooms: [] },
                        { tag: CHATS_TAG, rooms: [] },
                        { tag: DefaultTagID.LowPriority, rooms: [] },
                    ],
                });

                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                expect(viewModel.getSnapshot().isFlatList).toBe(true);
                expect(viewModel.getSnapshot().sections).toHaveLength(0);
            });

            it("should exclude favourite, low_priority and invites from filter list", () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                const snapshot = viewModel.getSnapshot();
                expect(snapshot.filterIds).not.toContain("favourite");
                expect(snapshot.filterIds).not.toContain("low_priority");
                expect(snapshot.filterIds).not.toContain("invites");
                // Other filters should still be present
                expect(snapshot.filterIds).toContain("unread");
                expect(snapshot.filterIds).toContain("people");
            });

            it("should omit empty sections from snapshot", () => {
                vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                    spaceId: "home",
                    sections: [
                        { tag: DefaultTagID.Favourite, rooms: [] },
                        { tag: CHATS_TAG, rooms: [regularRoom1] },
                        { tag: DefaultTagID.LowPriority, rooms: [] },
                    ],
                });

                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                const snapshot = viewModel.getSnapshot();
                expect(snapshot.sections).toHaveLength(1);
                expect(snapshot.sections[0].id).toBe(CHATS_TAG);
            });

            it("should create section header view models on demand", () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                const headerVM = viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite);
                expect(headerVM).toBeDefined();
                expect(headerVM.getSnapshot().id).toBe(DefaultTagID.Favourite);
                expect(headerVM.getSnapshot().isExpanded).toBe(true);
            });

            it.each([
                { tag: DefaultTagID.Favourite, showPeopleSection: false, title: "Favourites" },
                // Without a People section, the Chats section holds the direct messages too
                { tag: CHATS_TAG, showPeopleSection: false, title: "Chats" },
                { tag: CHATS_TAG, showPeopleSection: true, title: "Rooms" },
                { tag: DefaultTagID.DM, showPeopleSection: true, title: "People" },
            ])(
                'should title the $tag section header "$title" when showPeopleSection is $showPeopleSection',
                ({ tag, showPeopleSection, title }) => {
                    const getValueSpy = vi.spyOn(SettingsStore, "getValue");
                    const getValue = getValueSpy.getMockImplementation()!;
                    getValueSpy.mockImplementation((setting, roomId, excludeDefault) =>
                        setting === "RoomList.showPeopleSection"
                            ? showPeopleSection
                            : getValue(setting, roomId, excludeDefault),
                    );

                    viewModel = new RoomListViewModel({
                        client: matrixClient,
                        roomListStore: sdkContext.roomListStore,
                        spaceStore: SDKContextClass.instance.spaceStore,
                        roomViewStore: SDKContextClass.instance.roomViewStore,
                    });

                    expect(viewModel.getSectionHeaderViewModel(tag).getSnapshot().title).toBe(title);
                },
            );

            it("should retitle the Chats section header when showPeopleSection changes", () => {
                let showPeopleSection = false;
                let watchCallback: () => void = () => {};
                const getValueSpy = vi.spyOn(SettingsStore, "getValue");
                const getValue = getValueSpy.getMockImplementation()!;
                getValueSpy.mockImplementation((setting, roomId, excludeDefault) =>
                    setting === "RoomList.showPeopleSection"
                        ? showPeopleSection
                        : getValue(setting, roomId, excludeDefault),
                );
                vi.spyOn(SettingsStore, "watchSetting").mockImplementation((setting, _room, callback) => {
                    if (setting === "RoomList.showPeopleSection") watchCallback = callback as () => void;
                    return "watcher-id";
                });

                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    roomListStore: sdkContext.roomListStore,
                    spaceStore: SDKContextClass.instance.spaceStore,
                    roomViewStore: SDKContextClass.instance.roomViewStore,
                });
                expect(viewModel.getSectionHeaderViewModel(CHATS_TAG).getSnapshot().title).toBe("Chats");

                showPeopleSection = true;
                watchCallback();

                expect(viewModel.getSectionHeaderViewModel(CHATS_TAG).getSnapshot().title).toBe("Rooms");
            });

            it("should reuse section header view models", () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                const headerVM1 = viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite);
                const headerVM2 = viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite);
                expect(headerVM1).toBe(headerVM2);
            });

            it("should hide room IDs when a section is collapsed", async () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                // Collapse the favourite section
                const favHeader = viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite);
                await favHeader.onClick();
                expect(favHeader.isExpanded).toBe(false);

                const snapshot = viewModel.getSnapshot();
                const favSection = snapshot.sections.find((s) => s.id === DefaultTagID.Favourite);
                expect(favSection).toBeDefined();
                // Collapsed sections have an empty roomIds list
                expect(favSection!.roomIds).toEqual([]);

                // Other sections remain unaffected
                const chatsSection = snapshot.sections.find((s) => s.id === CHATS_TAG);
                expect(chatsSection!.roomIds).toEqual(["!reg1:server", "!reg2:server"]);
            });

            it("should compute activeRoomIndex relative to visible rooms when a section is collapsed", async () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                // Collapse the favourite section (which has 2 rooms: fav1, fav2)
                const favHeader = viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite);
                await favHeader.onClick();
                expect(favHeader.isExpanded).toBe(false);

                // Select regularRoom1, which is the first room in the chats section
                vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue("!reg1:server");
                dispatcher.dispatch({
                    action: Action.ActiveRoomChanged,
                    newRoomId: "!reg1:server",
                });

                // `waitFor` polls using real timers, which never fire while fake timers are
                // installed (and vitest fake timers aren't auto-detected by testing-library the
                // way jest's are). Use the fake-timer-aware flush helper instead.
                await flushPromisesWithFakeTimers();

                const snapshot = viewModel.getSnapshot();
                // The favourite section is collapsed so its 2 rooms are not visible.
                // regularRoom1 should be at index 0 in the visible list, not index 2.
                expect(snapshot.roomListState.activeRoomIndex).toBe(0);
            });

            it("should restore room IDs when a section is re-expanded", async () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                const favHeader = viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite);

                // Collapse then re-expand
                await favHeader.onClick();
                await favHeader.onClick();
                expect(favHeader.isExpanded).toBe(true);

                const snapshot = viewModel.getSnapshot();
                const favSection = snapshot.sections.find((s) => s.id === DefaultTagID.Favourite);
                expect(favSection!.roomIds).toEqual(["!fav1:server", "!fav2:server"]);
            });

            it("should update sections when room list changes", () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                const newFav = mkStubRoom("!fav3:server", "Fav 3", matrixClient);

                vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                    spaceId: "home",
                    sections: [
                        { tag: DefaultTagID.Favourite, rooms: [favRoom1, favRoom2, newFav] },
                        { tag: CHATS_TAG, rooms: [regularRoom1, regularRoom2] },
                        { tag: DefaultTagID.LowPriority, rooms: [lowPriorityRoom] },
                    ],
                });

                sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

                const snapshot = viewModel.getSnapshot();
                expect(snapshot.sections[0].roomIds).toEqual(["!fav1:server", "!fav2:server", "!fav3:server"]);
            });

            it("should preserve section collapse state across list updates", async () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                // Collapse favourites
                const favHeader = viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite);
                await favHeader.onClick();

                // Trigger a list update
                sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

                const snapshot = viewModel.getSnapshot();
                const favSection = snapshot.sections.find((s) => s.id === DefaultTagID.Favourite);
                expect(favSection!.roomIds).toEqual([]);
            });

            it("should track section collapse state per space", async () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                // Collapse favourites in the home space
                const favHeader = viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite);
                await favHeader.onClick();

                // Switch to a different space with its own rooms
                const spaceFav = mkStubRoom("!spacefav:server", "Space Fav", matrixClient);
                const spaceReg = mkStubRoom("!spacereg:server", "Space Reg", matrixClient);
                vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                    spaceId: "!space:server",
                    sections: [
                        { tag: DefaultTagID.Favourite, rooms: [spaceFav] },
                        { tag: CHATS_TAG, rooms: [spaceReg] },
                        { tag: DefaultTagID.LowPriority, rooms: [] },
                    ],
                });
                vi.spyOn(sdkContext.spaceStore, "getLastSelectedRoomIdForSpace").mockReturnValue(null);

                sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

                let snapshot = viewModel.getSnapshot();
                // Favourites should be expanded in the new space (per-space state)
                let favSection = snapshot.sections.find((s) => s.id === DefaultTagID.Favourite);
                expect(favSection).toBeDefined();
                expect(favSection!.roomIds).toEqual(["!spacefav:server"]);

                // Other sections should also be expanded
                let chatsSection = snapshot.sections.find((s) => s.id === CHATS_TAG);
                expect(chatsSection!.roomIds).toEqual(["!spacereg:server"]);

                // Switch back to home space
                vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                    spaceId: "home",
                    sections: [
                        { tag: DefaultTagID.Favourite, rooms: [favRoom1, favRoom2] },
                        { tag: CHATS_TAG, rooms: [regularRoom1] },
                        { tag: DefaultTagID.LowPriority, rooms: [] },
                    ],
                });

                sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

                snapshot = viewModel.getSnapshot();
                // Favourites should still be collapsed in the home space
                favSection = snapshot.sections.find((s) => s.id === DefaultTagID.Favourite);
                expect(favSection).toBeDefined();
                expect(favSection!.roomIds).toEqual([]);

                // Chats should be expanded
                chatsSection = snapshot.sections.find((s) => s.id === CHATS_TAG);
                expect(chatsSection!.roomIds).toEqual(["!reg1:server"]);
            });

            it("should apply filters across all sections", () => {
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                // Only favRoom1 is unread
                vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                    spaceId: "home",
                    sections: [
                        { tag: DefaultTagID.Favourite, rooms: [favRoom1] },
                        { tag: CHATS_TAG, rooms: [] },
                        { tag: DefaultTagID.LowPriority, rooms: [] },
                    ],
                    filterKeys: [FilterEnum.UnreadFilter],
                });

                viewModel.onToggleFilter("unread");

                const snapshot = viewModel.getSnapshot();
                expect(snapshot.activeFilterId).toBe("unread");
                // Only the favourite section should remain (chats and low priority are empty)
                expect(snapshot.sections).toHaveLength(1);
                expect(snapshot.sections[0].id).toBe(DefaultTagID.Favourite);
                expect(snapshot.sections[0].roomIds).toEqual(["!fav1:server"]);
            });

            describe("custom section visibility by originating space", () => {
                const customTag = `${CUSTOM_SECTION_TAG_PREFIX}test-uuid` as const;

                beforeEach(() => {
                    // isSectionVisibleInSpace reads the space store of the global context
                    vi.spyOn(SDKContextClass.instance.spaceStore, "enabledMetaSpaces", "get").mockReturnValue([
                        MetaSpace.Home,
                    ]);
                    vi.spyOn(SDKContextClass.instance.spaceStore, "spacePanelSpaces", "get").mockReturnValue([
                        mkStubRoom("!space:server", "My Space", matrixClient),
                    ]);
                    vi.spyOn(SettingsStore, "getValue").mockImplementation((setting: string) => {
                        if (setting === "RoomList.CustomSectionData")
                            return {
                                [customTag]: { tag: customTag, name: "My Section", spaceId: "!space:server" },
                            };
                        return false;
                    });
                });

                it("shows an empty custom section when viewing its originating space", () => {
                    vi.spyOn(SettingsStore, "getValue").mockImplementation((setting: string) => {
                        if (setting === "RoomList.CustomSectionData")
                            return { [customTag]: { tag: customTag, name: "My Section", spaceId: MetaSpace.Home } };
                        return false;
                    });
                    vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                        spaceId: MetaSpace.Home,
                        sections: [
                            { tag: customTag, rooms: [] },
                            { tag: CHATS_TAG, rooms: [regularRoom1] },
                        ],
                    });

                    viewModel = new RoomListViewModel({
                        client: matrixClient,
                        spaceStore: sdkContext.spaceStore,
                        roomViewStore: sdkContext.roomViewStore,
                        roomListStore: sdkContext.roomListStore,
                    });

                    expect(viewModel.getSnapshot().sections.some((s) => s.id === customTag)).toBe(true);
                });

                it("hides an empty custom section in a different space", () => {
                    vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                        spaceId: MetaSpace.Home,
                        sections: [
                            { tag: customTag, rooms: [] },
                            { tag: CHATS_TAG, rooms: [regularRoom1] },
                        ],
                    });

                    viewModel = new RoomListViewModel({
                        client: matrixClient,
                        spaceStore: sdkContext.spaceStore,
                        roomViewStore: sdkContext.roomViewStore,
                        roomListStore: sdkContext.roomListStore,
                    });

                    expect(viewModel.getSnapshot().sections.some((s) => s.id === customTag)).toBe(false);
                });

                it("shows a non-empty custom section regardless of originating space", () => {
                    vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                        spaceId: MetaSpace.Home,
                        sections: [
                            { tag: customTag, rooms: [regularRoom1] },
                            { tag: CHATS_TAG, rooms: [regularRoom2] },
                        ],
                    });

                    viewModel = new RoomListViewModel({
                        client: matrixClient,
                        spaceStore: sdkContext.spaceStore,
                        roomViewStore: sdkContext.roomViewStore,
                        roomListStore: sdkContext.roomListStore,
                    });

                    expect(viewModel.getSnapshot().sections.some((s) => s.id === customTag)).toBe(true);
                });
            });

            describe("Collapse/expand all sections", () => {
                it("should collapse all sections when Action.RoomListCollapseAllSections is dispatched", async () => {
                    viewModel = new RoomListViewModel({
                        client: matrixClient,
                        spaceStore: sdkContext.spaceStore,
                        roomViewStore: sdkContext.roomViewStore,
                        roomListStore: sdkContext.roomListStore,
                    });

                    const favHeader = viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite);
                    const chatsHeader = viewModel.getSectionHeaderViewModel(CHATS_TAG);
                    expect(favHeader.isExpanded).toBe(true);

                    dispatcher.dispatch({ action: Action.RoomListCollapseAllSections });
                    await flushPromisesWithFakeTimers();

                    expect(favHeader.isExpanded).toBe(false);
                    expect(chatsHeader.isExpanded).toBe(false);

                    const snapshot = viewModel.getSnapshot();
                    expect(snapshot.sections.find((s) => s.id === DefaultTagID.Favourite)!.roomIds).toEqual([]);
                    expect(snapshot.sections.find((s) => s.id === CHATS_TAG)!.roomIds).toEqual([]);
                });

                it("should expand all sections when Action.RoomListExpandAllSections is dispatched", async () => {
                    viewModel = new RoomListViewModel({
                        client: matrixClient,
                        spaceStore: sdkContext.spaceStore,
                        roomViewStore: sdkContext.roomViewStore,
                        roomListStore: sdkContext.roomListStore,
                    });

                    // Collapse first
                    const favHeader = viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite);
                    await favHeader.onClick();
                    expect(favHeader.isExpanded).toBe(false);

                    dispatcher.dispatch({ action: Action.RoomListExpandAllSections });
                    await flushPromisesWithFakeTimers();

                    expect(favHeader.isExpanded).toBe(true);
                    const snapshot = viewModel.getSnapshot();
                    expect(snapshot.sections.find((s) => s.id === DefaultTagID.Favourite)!.roomIds).toEqual([
                        "!fav1:server",
                        "!fav2:server",
                    ]);
                });
            });

            describe("notifyCollapseState", () => {
                it("should dispatch collapseSections=expand when all sections are expanded (default)", () => {
                    viewModel = new RoomListViewModel({
                        client: matrixClient,
                        spaceStore: sdkContext.spaceStore,
                        roomViewStore: sdkContext.roomViewStore,
                        roomListStore: sdkContext.roomListStore,
                    });

                    const dispatchSpy = vi.spyOn(dispatcher, "dispatch").mockImplementation(() => {});
                    sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

                    expect(dispatchSpy).toHaveBeenCalledWith({
                        action: Action.RoomListSectionsCollapseStateChanged,
                        collapseSections: "expand",
                    });
                });

                it("should dispatch collapseSection=collapse when all sections are collapsed", () => {
                    viewModel = new RoomListViewModel({
                        client: matrixClient,
                        spaceStore: sdkContext.spaceStore,
                        roomViewStore: sdkContext.roomViewStore,
                        roomListStore: sdkContext.roomListStore,
                    });

                    // Collapse all sections
                    viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite).isExpanded = false;
                    viewModel.getSectionHeaderViewModel(CHATS_TAG).isExpanded = false;
                    viewModel.getSectionHeaderViewModel(DefaultTagID.LowPriority).isExpanded = false;

                    const dispatchSpy = vi.spyOn(dispatcher, "dispatch").mockImplementation(() => {});
                    sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

                    expect(dispatchSpy).toHaveBeenCalledWith({
                        action: Action.RoomListSectionsCollapseStateChanged,
                        collapseSections: "collapse",
                    });
                });

                it.each([
                    { label: "flat list", chatsRooms: true },
                    { label: "empty room list", chatsRooms: false },
                ])("should dispatch collapseSection=undefined when it is a $label", ({ chatsRooms }) => {
                    vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                        spaceId: "home",
                        sections: [
                            { tag: DefaultTagID.Favourite, rooms: [] },
                            { tag: CHATS_TAG, rooms: chatsRooms ? [regularRoom1] : [] },
                            { tag: DefaultTagID.LowPriority, rooms: [] },
                        ],
                    });
                    viewModel = new RoomListViewModel({
                        client: matrixClient,
                        spaceStore: sdkContext.spaceStore,
                        roomViewStore: sdkContext.roomViewStore,
                        roomListStore: sdkContext.roomListStore,
                    });

                    const dispatchSpy = vi.spyOn(dispatcher, "dispatch").mockImplementation(() => {});
                    sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

                    expect(dispatchSpy).toHaveBeenCalledWith({
                        action: Action.RoomListSectionsCollapseStateChanged,
                        collapseSections: undefined,
                    });
                });
            });

            it("should apply sticky room within the correct section", async () => {
                stubClient();
                viewModel = new RoomListViewModel({
                    client: matrixClient,
                    spaceStore: sdkContext.spaceStore,
                    roomViewStore: sdkContext.roomViewStore,
                    roomListStore: sdkContext.roomListStore,
                });

                // Select favRoom1 (index 0 globally, index 0 in favourites section)
                vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue("!fav1:server");
                dispatcher.dispatch({
                    action: Action.ActiveRoomChanged,
                    newRoomId: "!fav1:server",
                });
                await flushPromisesWithFakeTimers();

                expect(viewModel.getSnapshot().roomListState.activeRoomIndex).toBe(0);

                // Room list update moves favRoom1 to second position within favourites
                vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                    spaceId: "home",
                    sections: [
                        { tag: DefaultTagID.Favourite, rooms: [favRoom2, favRoom1] },
                        { tag: CHATS_TAG, rooms: [regularRoom1, regularRoom2] },
                        { tag: DefaultTagID.LowPriority, rooms: [lowPriorityRoom] },
                    ],
                });

                sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

                // Sticky room should keep favRoom1 at index 0 within the favourites section
                const snapshot = viewModel.getSnapshot();
                expect(snapshot.sections[0].roomIds[0]).toBe("!fav1:server");
                expect(snapshot.roomListState.activeRoomIndex).toBe(0);
            });

            describe("Drag and drop", () => {
                beforeEach(() => {
                    viewModel = new RoomListViewModel({
                        client: matrixClient,
                        spaceStore: sdkContext.spaceStore,
                        roomViewStore: sdkContext.roomViewStore,
                        roomListStore: sdkContext.roomListStore,
                    });
                    // Ensure section header VMs are created before tests that interact with them
                    viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite);
                    viewModel.getSectionHeaderViewModel(CHATS_TAG);
                    viewModel.getSectionHeaderViewModel(DefaultTagID.LowPriority);
                });

                it("should delegate changeSectionOrder to RoomListStoreV3.reorderSection", async () => {
                    const reorderSpy = vi
                        .spyOn(sdkContext.roomListStore, "reorderSection")
                        .mockResolvedValue(undefined);

                    await viewModel.changeSectionOrder(DefaultTagID.Favourite, CHATS_TAG);

                    expect(reorderSpy).toHaveBeenCalledWith(DefaultTagID.Favourite, CHATS_TAG);
                });

                it("should scroll the moved section back into view after reordering", async () => {
                    vi.spyOn(sdkContext.roomListStore, "reorderSection").mockResolvedValue(undefined);

                    await viewModel.changeSectionOrder(DefaultTagID.Favourite, CHATS_TAG);
                    expect(viewModel.getSnapshot().roomListState.scrollToSectionTag).toBe(DefaultTagID.Favourite);
                });

                it("should collapse every section on drag start", () => {
                    expect(viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite).isExpanded).toBe(true);

                    viewModel.onSectionOrRoomDragStart();

                    expect(viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite).isExpanded).toBe(false);
                    expect(viewModel.getSectionHeaderViewModel(CHATS_TAG).isExpanded).toBe(false);
                    expect(viewModel.getSectionHeaderViewModel(DefaultTagID.LowPriority).isExpanded).toBe(false);

                    for (const section of viewModel.getSnapshot().sections) {
                        expect(section.roomIds).toEqual([]);
                    }
                });

                it("should restore the pre-drag expansion state on drag end", async () => {
                    // Collapse Favourite before the drag; other sections remain expanded
                    await viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite).onClick();

                    viewModel.onSectionOrRoomDragStart();
                    viewModel.onSectionOrRoomDragEnd();

                    expect(viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite).isExpanded).toBe(false);
                    expect(viewModel.getSectionHeaderViewModel(CHATS_TAG).isExpanded).toBe(true);
                    expect(viewModel.getSectionHeaderViewModel(DefaultTagID.LowPriority).isExpanded).toBe(true);

                    const snapshot = viewModel.getSnapshot();
                    expect(snapshot.sections.find((s) => s.id === DefaultTagID.Favourite)!.roomIds).toEqual([]);
                    expect(snapshot.sections.find((s) => s.id === CHATS_TAG)!.roomIds).toEqual([
                        "!reg1:server",
                        "!reg2:server",
                    ]);
                    expect(snapshot.sections.find((s) => s.id === DefaultTagID.LowPriority)!.roomIds).toEqual([
                        "!low1:server",
                    ]);
                });

                it("should re-snapshot expansion state on each drag start", async () => {
                    // First cycle: Favourite is collapsed before the drag
                    await viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite).onClick();
                    viewModel.onSectionOrRoomDragStart();
                    viewModel.onSectionOrRoomDragEnd();

                    // Between cycles: collapse CHATS_TAG as well
                    await viewModel.getSectionHeaderViewModel(CHATS_TAG).onClick();
                    viewModel.onSectionOrRoomDragStart();
                    viewModel.onSectionOrRoomDragEnd();

                    // The second drag end must restore the state captured at the second drag start
                    // (Favourite collapsed, CHATS_TAG collapsed, LowPriority expanded), not the first cycle's snapshot.
                    expect(viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite).isExpanded).toBe(false);
                    expect(viewModel.getSectionHeaderViewModel(CHATS_TAG).isExpanded).toBe(false);
                    expect(viewModel.getSectionHeaderViewModel(DefaultTagID.LowPriority).isExpanded).toBe(true);
                });

                it("should be a no-op when drag end is called without drag start", () => {
                    viewModel.onSectionOrRoomDragEnd();

                    expect(viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite).isExpanded).toBe(true);
                    expect(viewModel.getSectionHeaderViewModel(CHATS_TAG).isExpanded).toBe(true);
                    expect(viewModel.getSectionHeaderViewModel(DefaultTagID.LowPriority).isExpanded).toBe(true);

                    const snapshot = viewModel.getSnapshot();
                    expect(snapshot.sections.find((s) => s.id === DefaultTagID.Favourite)!.roomIds).toEqual([
                        "!fav1:server",
                        "!fav2:server",
                    ]);
                    expect(snapshot.sections.find((s) => s.id === CHATS_TAG)!.roomIds).toEqual([
                        "!reg1:server",
                        "!reg2:server",
                    ]);
                    expect(snapshot.sections.find((s) => s.id === DefaultTagID.LowPriority)!.roomIds).toEqual([
                        "!low1:server",
                    ]);
                });
            });
        });
    });

    describe("changeRoomSection", () => {
        beforeEach(() => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                spaceStore: sdkContext.spaceStore,
                roomViewStore: sdkContext.roomViewStore,
                roomListStore: sdkContext.roomListStore,
            });
            vi.mocked(tagRoom).mockClear();
        });

        it("should call tagRoom with the room and target tag", () => {
            vi.spyOn(matrixClient, "getRoom").mockReturnValue(room1);
            vi.mocked(getSectionTagForRoom).mockReturnValue(null);

            viewModel.changeRoomSection(room1.roomId, DefaultTagID.Favourite);

            expect(tagRoom).toHaveBeenCalledWith(room1, DefaultTagID.Favourite, true);
        });

        it("should do nothing when the room is not found", () => {
            vi.spyOn(matrixClient, "getRoom").mockReturnValue(null);

            viewModel.changeRoomSection("!unknown:server", DefaultTagID.Favourite);

            expect(tagRoom).not.toHaveBeenCalled();
        });

        it("should do nothing when the room is already in the target section", () => {
            vi.spyOn(matrixClient, "getRoom").mockReturnValue(room1);
            vi.mocked(getSectionTagForRoom).mockReturnValue(DefaultTagID.Favourite);

            viewModel.changeRoomSection(room1.roomId, DefaultTagID.Favourite);

            expect(tagRoom).not.toHaveBeenCalled();
        });
    });

    describe("scrolling the active room into view", () => {
        beforeEach(() => {
            // Dispatching ViewRoom is also handled by the global RoomViewStore, which calls
            // MatrixClientPeg.safeGet(); stubClient sets up the peg so that doesn't throw.
            stubClient();
        });

        it.each([
            [
                "a ViewRoom dispatch asking for the tile",
                { action: Action.ViewRoom, room_id: "!room2:server", show_room_tile: true, metricsTrigger: undefined },
            ],
            ["the active room changing", { action: Action.ActiveRoomChanged, newRoomId: "!room2:server" }],
        ])("should scroll a room into view in a flat list on %s", async (_trigger, payload) => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                roomViewStore: sdkContext.roomViewStore,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            const scrollSpy = vi.fn();
            viewModel.setScrollToIndex(scrollSpy);

            dispatcher.dispatch(payload);

            // Flat list: entry index == room index.
            await waitFor(() => expect(scrollSpy).toHaveBeenCalledWith(1));
        });

        it("should scroll a room into view in a grouped list, accounting for section headers", async () => {
            const favRoom1 = mkStubRoom("!fav1:server", "Fav 1", matrixClient);
            const favRoom2 = mkStubRoom("!fav2:server", "Fav 2", matrixClient);
            const regularRoom1 = mkStubRoom("!reg1:server", "Reg 1", matrixClient);
            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "home",
                sections: [
                    { tag: DefaultTagID.Favourite, rooms: [favRoom1, favRoom2] },
                    { tag: CHATS_TAG, rooms: [regularRoom1] },
                ],
            });
            viewModel = new RoomListViewModel({
                client: matrixClient,
                roomViewStore: sdkContext.roomViewStore,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            const scrollSpy = vi.fn();
            viewModel.setScrollToIndex(scrollSpy);

            dispatcher.dispatch({
                action: Action.ViewRoom,
                room_id: "!reg1:server",
                show_room_tile: true,
                metricsTrigger: undefined,
            });

            // Entry space: [Fav header(0), fav1(1), fav2(2), Chats header(3), reg1(4)]
            await waitFor(() => expect(scrollSpy).toHaveBeenCalledWith(4));
        });

        it("should not scroll when the room is not in the current list", async () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                roomViewStore: sdkContext.roomViewStore,
                spaceStore: sdkContext.spaceStore,
                roomListStore: sdkContext.roomListStore,
            });
            const scrollSpy = vi.fn();
            viewModel.setScrollToIndex(scrollSpy);

            dispatcher.dispatch({
                action: Action.ViewRoom,
                room_id: "!nope:server",
                show_room_tile: true,
                metricsTrigger: undefined,
            });

            await flushPromises();
            expect(scrollSpy).not.toHaveBeenCalled();
        });

        it("should expand a collapsed section whose header view model does not exist yet", async () => {
            const favRoom1 = mkStubRoom("!fav1:server", "Fav 1", matrixClient);
            const favRoom2 = mkStubRoom("!fav2:server", "Fav 2", matrixClient);
            const regularRoom1 = mkStubRoom("!reg1:server", "Reg 1", matrixClient);
            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "home",
                sections: [
                    { tag: DefaultTagID.Favourite, rooms: [favRoom1, favRoom2] },
                    { tag: CHATS_TAG, rooms: [regularRoom1] },
                ],
            });
            // Favourites is collapsed from a previous session, and no header view model has been
            // created for it yet.
            sectionExpansionState = { home: { [DefaultTagID.Favourite]: false } };

            viewModel = new RoomListViewModel({
                client: matrixClient,
                roomListStore: sdkContext.roomListStore,
                roomViewStore: sdkContext.roomViewStore,
                spaceStore: sdkContext.spaceStore,
            });
            const scrollSpy = vi.fn();
            viewModel.setScrollToIndex(scrollSpy);

            dispatcher.dispatch({
                action: Action.ActiveRoomChanged,
                newRoomId: "!fav2:server",
            });

            // Entry space: [Fav header(0), fav1(1), fav2(2), Chats header(3), reg1(4)]
            await waitFor(() => expect(scrollSpy).toHaveBeenCalledWith(2));
            expect(viewModel.getSectionHeaderViewModel(DefaultTagID.Favourite).isExpanded).toBe(true);
        });

        it("should scroll once the view registers its scroll handle", async () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                roomListStore: sdkContext.roomListStore,
                roomViewStore: sdkContext.roomViewStore,
                spaceStore: sdkContext.spaceStore,
            });

            // The room is opened before the view has mounted, so there is nothing to scroll with.
            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue("!room2:server");
            dispatcher.dispatch({
                action: Action.ActiveRoomChanged,
                newRoomId: "!room2:server",
            });
            await flushPromises();

            const scrollSpy = vi.fn();
            viewModel.setScrollToIndex(scrollSpy);

            await waitFor(() => expect(scrollSpy).toHaveBeenCalledWith(1));
        });

        it("should scroll once the room shows up after a space change", async () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                roomListStore: sdkContext.roomListStore,
                roomViewStore: sdkContext.roomViewStore,
                spaceStore: sdkContext.spaceStore,
            });
            const scrollSpy = vi.fn();
            viewModel.setScrollToIndex(scrollSpy);

            // The room lives in another space, so it is not in the list yet.
            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue("!spacereg:server");
            dispatcher.dispatch({
                action: Action.ActiveRoomChanged,
                newRoomId: "!spacereg:server",
            });
            await flushPromises();
            expect(scrollSpy).not.toHaveBeenCalled();

            // The space switch settles and the room list is refreshed.
            const spaceRoom = mkStubRoom("!spacereg:server", "Space Reg", matrixClient);
            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "!space:server",
                sections: [{ tag: CHATS_TAG, rooms: [room1, spaceRoom] }],
            });
            vi.spyOn(sdkContext.spaceStore, "getLastSelectedRoomIdForSpace").mockReturnValue(null);
            sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);

            await waitFor(() => expect(scrollSpy).toHaveBeenCalledWith(1));
        });

        it("should drop a pending request once the user leaves the room", async () => {
            viewModel = new RoomListViewModel({
                client: matrixClient,
                roomListStore: sdkContext.roomListStore,
                roomViewStore: sdkContext.roomViewStore,
                spaceStore: sdkContext.spaceStore,
            });
            const scrollSpy = vi.fn();
            viewModel.setScrollToIndex(scrollSpy);

            // A room that isn't in the list, so the request has to wait.
            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue("!spacereg:server");
            dispatcher.dispatch({
                action: Action.ActiveRoomChanged,
                newRoomId: "!spacereg:server",
            });
            await flushPromises();
            expect(scrollSpy).not.toHaveBeenCalled();

            // The user closes the room, so nothing replaces the waiting request.
            vi.spyOn(sdkContext.roomViewStore, "getRoomId").mockReturnValue(null);
            dispatcher.dispatch({ action: Action.ActiveRoomChanged, newRoomId: null });
            await flushPromises();
            scrollSpy.mockClear();

            // The room finally turns up, but the request has already been dropped.
            const spaceRoom = mkStubRoom("!spacereg:server", "Space Reg", matrixClient);
            vi.spyOn(sdkContext.roomListStore, "getSortedRoomsInActiveSpace").mockReturnValue({
                spaceId: "home",
                sections: [{ tag: CHATS_TAG, rooms: [room1, spaceRoom] }],
            });
            sdkContext.roomListStore.emit(RoomListStoreV3Event.ListsUpdate);
            await flushPromises();

            expect(scrollSpy).not.toHaveBeenCalled();
        });
    });
});
