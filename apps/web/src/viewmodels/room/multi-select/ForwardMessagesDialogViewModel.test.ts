/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type MatrixClient, type MatrixEvent, type Room } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { mkMessage, mkStubRoom, stubClient, tearDownAfterTest } from "test-utils";

import { ForwardMessagesDialogViewModel, MAX_FORWARD_ROOMS } from "./ForwardMessagesDialogViewModel";
import DMRoomMap from "../../../utils/DMRoomMap";
import * as forwardEventsModule from "../../../events/forward/forwardEvents";

const userId = "@alice:example.org";
const sourceRoomId = "!source:example.org";
const dmRoomId = "!dm:example.org";

describe("ForwardMessagesDialogViewModel", () => {
    let matrixClient: MatrixClient;
    let rooms: Room[];
    let events: MatrixEvent[];
    let onFinished: (roomIds?: string[]) => void;

    /** A joined room the user can send to, unless changed with `overrides`. */
    function mkRoom(id: string, name: string, overrides: Partial<Record<keyof Room, unknown>> = {}): Room {
        const room = mkStubRoom(`!${id}:example.org`, name, matrixClient);
        Object.assign(room, overrides);
        return room;
    }

    function createVm(recentRooms: Room[] = []): ForwardMessagesDialogViewModel {
        return tearDownAfterTest(
            new ForwardMessagesDialogViewModel({ matrixClient, events, sourceRoomId, recentRooms, onFinished }),
        );
    }

    /** The names of the chats in the main list. */
    const namesOf = (vm: ForwardMessagesDialogViewModel): string[] => vm.getSnapshot().rooms.map((room) => room.name);

    beforeEach(() => {
        matrixClient = stubClient();
        rooms = [
            mkRoom("source", "Source"),
            mkRoom("alpha", "Alpha"),
            mkRoom("dm", "Bob"),
            mkRoom("beta", "Beta", { getCanonicalAlias: vi.fn().mockReturnValue("#beta:example.org") }),
            mkRoom("space", "Space", { isSpaceRoom: vi.fn().mockReturnValue(true) }),
            mkRoom("readonly", "Read only", { maySendMessage: vi.fn().mockReturnValue(false) }),
            mkRoom("invited", "Invited", { getMyMembership: vi.fn().mockReturnValue(KnownMembership.Invite) }),
            mkRoom("gamma", "Gamma"),
            mkRoom("delta", "Delta"),
            mkRoom("epsilon", "Epsilon"),
            mkRoom("zeta", "Zeta"),
        ];
        vi.mocked(matrixClient.getVisibleRooms).mockReturnValue(rooms);
        vi.mocked(matrixClient.getRoom).mockImplementation((id) => rooms.find((room) => room.roomId === id) ?? null);
        vi.spyOn(DMRoomMap, "shared").mockReturnValue({
            getUserIdForRoomId: (id: string) => (id === dmRoomId ? "@bob:example.org" : undefined),
        } as unknown as DMRoomMap);

        events = [mkMessage({ event: true, room: sourceRoomId, user: userId, msg: "Hello" })];
        onFinished = vi.fn();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe("lists", () => {
        it("lists the chats the user can send to, apart from the source chat", () => {
            const vm = createVm();
            expect(namesOf(vm)).toEqual(["Alpha", "Bob", "Beta", "Gamma", "Delta", "Epsilon", "Zeta"]);
        });

        it("describes people by their user ID and rooms by their address", () => {
            const vm = createVm();
            const byName = (name: string) => vm.getSnapshot().rooms.find((room) => room.name === name)!;

            expect(byName("Bob").description).toBe("@bob:example.org");
            expect(byName("Beta").description).toBe("#beta:example.org");
            expect(byName("Alpha").description).toBe("!alpha:example.org");
        });

        it("shows when people were last active, but not rooms", () => {
            const vm = createVm();
            const byName = (name: string) => vm.getSnapshot().rooms.find((room) => room.name === name)!;

            expect(byName("Bob").timestamp).toBe(rooms[2].getLastActiveTimestamp());
            expect(byName("Alpha").timestamp).toBeUndefined();
        });

        it("suggests up to five of the recent chats the user can send to", () => {
            const recentRooms = [rooms[0], rooms[4], rooms[7], rooms[1], rooms[8], rooms[9], rooms[10], rooms[3]];
            const vm = createVm(recentRooms);

            // The source chat and the space are left out.
            expect(vm.getSnapshot().suggestions?.map((room) => room.name)).toEqual([
                "Gamma",
                "Alpha",
                "Delta",
                "Epsilon",
                "Zeta",
            ]);
        });

        it("has no suggestions without recent chats", () => {
            const vm = createVm();
            expect(vm.getSnapshot().suggestions).toEqual([]);
        });

        it("lists only the matching chats, without suggestions, while searching", () => {
            const vm = createVm([rooms[1]]);

            vm.search("ta");
            // Names where the text comes earlier are listed first.
            expect(namesOf(vm)).toEqual(["Beta", "Zeta", "Delta"]);
            expect(vm.getSnapshot().suggestions).toBeUndefined();

            vm.search("");
            expect(namesOf(vm)).toHaveLength(7);
            expect(vm.getSnapshot().suggestions).toHaveLength(1);
        });

        it("matches room addresses", () => {
            const vm = createVm();
            vm.search("#beta");
            expect(namesOf(vm)).toEqual(["Beta"]);
        });
    });

    describe("picking", () => {
        it("picks and removes chats", () => {
            const vm = createVm([rooms[1]]);

            vm.toggleRoom(rooms[1].roomId);
            expect(vm.getSnapshot().selectedRooms.map((room) => room.name)).toEqual(["Alpha"]);
            expect(vm.getSnapshot().rooms.find((room) => room.name === "Alpha")?.selected).toBe(true);
            expect(vm.getSnapshot().suggestions?.[0].selected).toBe(true);

            vm.toggleRoom(rooms[1].roomId);
            expect(vm.getSnapshot().selectedRooms).toEqual([]);
            expect(vm.getSnapshot().rooms.find((room) => room.name === "Alpha")?.selected).toBe(false);
        });

        it("keeps the search when a chat is picked", () => {
            const vm = createVm();
            vm.search("ta");

            vm.toggleRoom(rooms[3].roomId);
            expect(namesOf(vm)).toEqual(["Beta", "Zeta", "Delta"]);
        });

        it(`ignores chats over the limit of ${MAX_FORWARD_ROOMS}`, () => {
            const vm = createVm();
            const allowed = [1, 2, 3, 7, 8].map((i) => rooms[i].roomId);
            allowed.forEach((id) => vm.toggleRoom(id));

            vm.toggleRoom(rooms[9].roomId);
            expect(vm.getSnapshot().selectedRooms.map((room) => room.id)).toEqual(allowed);
            expect(vm.getSnapshot().maxRooms).toBe(MAX_FORWARD_ROOMS);

            // Removing one makes room for another.
            vm.toggleRoom(allowed[0]);
            vm.toggleRoom(rooms[9].roomId);
            expect(vm.getSnapshot().selectedRooms.map((room) => room.id)).toContain(rooms[9].roomId);
        });

        it("removes the chat picked last", () => {
            const vm = createVm();
            vm.toggleRoom(rooms[2].roomId);
            vm.toggleRoom(rooms[1].roomId);

            vm.unSelectLastRoom();
            expect(vm.getSnapshot().selectedRooms.map((room) => room.name)).toEqual(["Bob"]);
        });

        it("does nothing when removing the last chat with none picked", () => {
            const vm = createVm();
            const snapshot = vm.getSnapshot();

            vm.unSelectLastRoom();
            expect(vm.getSnapshot()).toBe(snapshot);
        });
    });

    describe("forward and cancel", () => {
        it("starts forwarding to the picked chats and closes", () => {
            const forwardEvents = vi.spyOn(forwardEventsModule, "forwardEvents").mockResolvedValue();
            const vm = createVm();
            vm.toggleRoom(rooms[2].roomId);
            vm.toggleRoom(rooms[1].roomId);

            vm.forward();

            const roomIds = [rooms[2].roomId, rooms[1].roomId];
            expect(forwardEvents).toHaveBeenCalledWith(matrixClient, events, roomIds);
            expect(onFinished).toHaveBeenCalledWith(roomIds);
        });

        it("does nothing on forward with no chat picked", () => {
            const forwardEvents = vi.spyOn(forwardEventsModule, "forwardEvents").mockResolvedValue();
            const vm = createVm();

            vm.forward();

            expect(forwardEvents).not.toHaveBeenCalled();
            expect(onFinished).not.toHaveBeenCalled();
        });

        it("closes without forwarding on cancel", () => {
            const forwardEvents = vi.spyOn(forwardEventsModule, "forwardEvents").mockResolvedValue();
            const vm = createVm();
            vm.toggleRoom(rooms[1].roomId);

            vm.cancel();

            expect(forwardEvents).not.toHaveBeenCalled();
            expect(onFinished).toHaveBeenCalledWith();
        });
    });

    it("renders the avatar of a known chat only", () => {
        const vm = createVm();
        const [alpha] = vm.getSnapshot().rooms;

        expect(vm.renderRoomAvatar(alpha, "32px")).not.toBeNull();
        expect(vm.renderRoomAvatar({ ...alpha, id: "!unknown:example.org" }, "32px")).toBeNull();
    });
});
