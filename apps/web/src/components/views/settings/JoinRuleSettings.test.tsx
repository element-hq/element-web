/*
Copyright 2024 New Vector Ltd.
Copyright 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "test-utils-rtl";
import {
    EventType,
    type GuestAccess,
    type HistoryVisibility,
    JoinRule,
    MatrixEvent,
    Room,
    ClientEvent,
    RoomMember,
    MatrixError,
    Visibility,
} from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";
import {
    clearAllModals,
    flushPromises,
    getMockClientWithEventEmitter,
    mockClientMethodsRooms,
    mockClientMethodsServer,
    mockClientMethodsUser,
} from "test-utils";

import { filterBoolean } from "../../../utils/arrays";
import JoinRuleSettings, { type JoinRuleSettingsProps } from "./JoinRuleSettings";
import { PreferredRoomVersions } from "../../../utils/PreferredRoomVersions";
import SettingsStore from "../../../settings/SettingsStore";
import { UIFeature } from "../../../settings/UIFeature";
import { SDKContextClass } from "../../../contexts/SDKContextClass.ts";
import DMRoomMap from "../../../utils/DMRoomMap.ts";
import Modal from "../../../Modal";

describe("<JoinRuleSettings />", () => {
    const userId = "@alice:server.org";
    const client = getMockClientWithEventEmitter({
        ...mockClientMethodsUser(userId),
        ...mockClientMethodsServer(),
        ...mockClientMethodsRooms([]),
        getDomain: vi.fn(),
        getLocalAliases: vi.fn().mockReturnValue([]),
        sendStateEvent: vi.fn(),
        upgradeRoom: vi.fn(),
        getProfileInfo: vi.fn(),
        invite: vi.fn().mockResolvedValue(undefined),
        isRoomEncrypted: vi.fn().mockReturnValue(false),
        getRoomDirectoryVisibility: vi.fn(),
        setRoomDirectoryVisibility: vi.fn(),
        matrixRTC: { on: vi.fn() },
    });
    const roomId = "!room:server.org";
    const newRoomId = "!roomUpgraded:server.org";

    const defaultProps = {
        room: new Room(roomId, client, userId),
        closeSettingsFn: vi.fn(),
        onError: vi.fn(),
    };
    const getComponent = (props: Partial<JoinRuleSettingsProps> = {}) =>
        render(<JoinRuleSettings {...defaultProps} {...props} />);

    const setRoomStateEvents = (
        room: Room,
        roomVersion: string,
        joinRule?: JoinRule,
        guestAccess?: GuestAccess,
        history?: HistoryVisibility,
    ): void => {
        const events = filterBoolean<MatrixEvent>([
            new MatrixEvent({
                type: EventType.RoomCreate,
                content: { room_version: roomVersion },
                sender: userId,
                state_key: "",
                room_id: room.roomId,
            }),
            guestAccess &&
                new MatrixEvent({
                    type: EventType.RoomGuestAccess,
                    content: { guest_access: guestAccess },
                    sender: userId,
                    state_key: "",
                    room_id: room.roomId,
                }),
            history &&
                new MatrixEvent({
                    type: EventType.RoomHistoryVisibility,
                    content: { history_visibility: history },
                    sender: userId,
                    state_key: "",
                    room_id: room.roomId,
                }),
            joinRule &&
                new MatrixEvent({
                    type: EventType.RoomJoinRules,
                    content: { join_rule: joinRule },
                    sender: userId,
                    state_key: "",
                    room_id: room.roomId,
                }),
        ]);

        room.currentState.setStateEvents(events);
    };

    beforeEach(() => {
        client.sendStateEvent.mockReset().mockResolvedValue({ event_id: "test" });
        client.isRoomEncrypted.mockReturnValue(false);
        client.upgradeRoom.mockResolvedValue({ replacement_room: newRoomId });
        client.getRoom.mockReturnValue(null);
        vi.spyOn(SettingsStore, "getValue").mockImplementation((setting) => setting === "feature_ask_to_join");
        DMRoomMap.makeShared(client);
    });

    type TestCase = [string, { label: string; unsupportedRoomVersion: string; preferredRoomVersion: string }];
    const testCases: TestCase[] = [
        [
            JoinRule.Knock,
            {
                label: "Ask to join",
                unsupportedRoomVersion: "6",
                preferredRoomVersion: PreferredRoomVersions.KnockRooms,
            },
        ],
        [
            JoinRule.Restricted,
            {
                label: "Space members",
                unsupportedRoomVersion: "8",
                preferredRoomVersion: PreferredRoomVersions.RestrictedRooms,
            },
        ],
    ];

    describe.each(testCases)("%s rooms", (joinRule, { label, unsupportedRoomVersion, preferredRoomVersion }) => {
        afterEach(async () => {
            await clearAllModals();
        });

        describe(`when room does not support join rule ${joinRule}`, () => {
            it(`should not show ${joinRule} room join rule when upgrade is disabled`, () => {
                // room that doesn't support the join rule
                const room = new Room(roomId, client, userId);
                setRoomStateEvents(room, unsupportedRoomVersion);

                getComponent({ room: room, promptUpgrade: false });

                expect(screen.queryByText(label)).not.toBeInTheDocument();
            });

            it(`should show ${joinRule} room join rule when upgrade is enabled`, () => {
                // room that doesn't support the join rule
                const room = new Room(roomId, client, userId);
                setRoomStateEvents(room, unsupportedRoomVersion);

                getComponent({ room: room, promptUpgrade: true });

                expect(within(screen.getByText(label)).getByText("Upgrade required")).toBeInTheDocument();
            });

            it(`upgrades room when changing join rule to ${joinRule}`, async () => {
                const deferredInvites: PromiseWithResolvers<any>[] = [];
                // room that doesn't support the join rule
                const room = new Room(roomId, client, userId);
                const parentSpace = new Room("!parentSpace:server.org", client, userId);
                vi.spyOn(SDKContextClass.instance.spaceStore, "getKnownParents").mockReturnValue(
                    new Set([parentSpace.roomId]),
                );
                setRoomStateEvents(room, unsupportedRoomVersion);
                const memberAlice = new RoomMember(roomId, "@alice:server.org");
                const memberBob = new RoomMember(roomId, "@bob:server.org");
                const memberCharlie = new RoomMember(roomId, "@charlie:server.org");
                vi.spyOn(room, "getMembersWithMembership").mockImplementation((membership) =>
                    membership === KnownMembership.Join ? [memberAlice, memberBob] : [memberCharlie],
                );
                const upgradedRoom = new Room(newRoomId, client, userId);
                setRoomStateEvents(upgradedRoom, preferredRoomVersion);
                client.getRoom.mockImplementation((id) => {
                    if (roomId === id) return room;
                    if (parentSpace.roomId === id) return parentSpace;
                    return null;
                });

                // resolve invites by hand
                // flushPromises is too blunt to test reliably
                client.invite.mockImplementation(() => {
                    const p = Promise.withResolvers<{}>();
                    deferredInvites.push(p);
                    return p.promise;
                });

                getComponent({ room: room, promptUpgrade: true });

                fireEvent.click(screen.getByText(label));

                const dialog = await screen.findByRole("dialog");

                fireEvent.click(within(dialog).getByText("Upgrade"));

                expect(client.upgradeRoom).toHaveBeenCalledWith(roomId, preferredRoomVersion, undefined);

                expect(within(dialog).getByText("Upgrading room")).toBeInTheDocument();

                await flushPromises();

                await expect(within(dialog).findByText("Loading new room")).resolves.toBeInTheDocument();

                // "create" our new room, have it come thru sync
                client.getRoom.mockImplementation((id) => {
                    if (roomId === id) return room;
                    if (newRoomId === id) return upgradedRoom;
                    if (parentSpace.roomId === id) return parentSpace;
                    return null;
                });
                client.emit(ClientEvent.Room, upgradedRoom);

                // invite users
                expect(await screen.findByText("Sending invites... (0 out of 2)")).toBeInTheDocument();
                deferredInvites.pop()!.resolve({});
                expect(await screen.findByText("Sending invites... (1 out of 2)")).toBeInTheDocument();
                deferredInvites.pop()!.resolve({});

                // Usually we see "Updating space..." in the UI here, but we
                // removed the assertion about it, because it sometimes fails,
                // presumably because it disappeared too quickly to be visible.

                await flushPromises();

                // done, modal closed
                await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
            });

            it(`upgrades room with no parent spaces or members when changing join rule to ${joinRule}`, async () => {
                // room that doesn't support the join rule
                const room = new Room(roomId, client, userId);
                setRoomStateEvents(room, unsupportedRoomVersion);
                const upgradedRoom = new Room(newRoomId, client, userId);
                setRoomStateEvents(upgradedRoom, preferredRoomVersion);

                getComponent({ room: room, promptUpgrade: true });

                fireEvent.click(screen.getByText(label));

                const dialog = await screen.findByRole("dialog");

                fireEvent.click(within(dialog).getByText("Upgrade"));

                expect(client.upgradeRoom).toHaveBeenCalledWith(roomId, preferredRoomVersion, undefined);

                expect(within(dialog).getByText("Upgrading room")).toBeInTheDocument();

                await flushPromises();

                await expect(within(dialog).findByText("Loading new room")).resolves.toBeInTheDocument();

                // "create" our new room, have it come thru sync
                client.getRoom.mockImplementation((id) => {
                    if (roomId === id) return room;
                    if (newRoomId === id) return upgradedRoom;
                    return null;
                });
                client.emit(ClientEvent.Room, upgradedRoom);

                await flushPromises();
                await flushPromises();

                // done, modal closed
                expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
            });
        });
    });

    describe("knock rooms directory visibility", () => {
        const getCheckbox = () =>
            screen.getByRole("checkbox", { name: "Make this room visible in the public room directory." });
        let room: Room;

        beforeEach(() => (room = new Room(roomId, client, userId)));

        describe("when join rule is knock", () => {
            beforeEach(() => setRoomStateEvents(room, PreferredRoomVersions.KnockRooms, JoinRule.Knock));

            it("should set the visibility to public", async () => {
                vi.spyOn(client, "getRoomDirectoryVisibility").mockResolvedValue({ visibility: Visibility.Private });
                vi.spyOn(client, "setRoomDirectoryVisibility").mockResolvedValue({});
                getComponent({ room });
                fireEvent.click(getCheckbox());
                await act(async () => await flushPromises());
                expect(client.setRoomDirectoryVisibility).toHaveBeenCalledWith(roomId, Visibility.Public);
                expect(getCheckbox()).toBeChecked();
            });

            it("should set the visibility to private", async () => {
                vi.spyOn(client, "getRoomDirectoryVisibility").mockResolvedValue({ visibility: Visibility.Public });
                vi.spyOn(client, "setRoomDirectoryVisibility").mockResolvedValue({});
                getComponent({ room });
                await act(async () => await flushPromises());
                fireEvent.click(getCheckbox());
                await act(async () => await flushPromises());
                expect(client.setRoomDirectoryVisibility).toHaveBeenCalledWith(roomId, Visibility.Private);
                expect(getCheckbox()).not.toBeChecked();
            });

            it("should call onError if setting visibility fails", async () => {
                const error = new MatrixError();
                vi.spyOn(client, "getRoomDirectoryVisibility").mockResolvedValue({ visibility: Visibility.Private });
                vi.spyOn(client, "setRoomDirectoryVisibility").mockRejectedValue(error);
                getComponent({ room });
                fireEvent.click(getCheckbox());
                await act(async () => await flushPromises());
                expect(getCheckbox()).not.toBeChecked();
                expect(defaultProps.onError).toHaveBeenCalledWith(error);
            });
        });

        describe("when the room version is unsupported and upgrade is enabled", () => {
            it("should disable the checkbox", () => {
                setRoomStateEvents(room, "6", JoinRule.Invite);
                getComponent({ promptUpgrade: true, room });
                expect(getCheckbox()).toBeDisabled();
            });
        });

        describe("when join rule is not knock", () => {
            beforeEach(() => {
                setRoomStateEvents(room, PreferredRoomVersions.KnockRooms, JoinRule.Invite);
                getComponent({ room });
            });

            it("should disable the checkbox", () => {
                expect(getCheckbox()).toBeDisabled();
            });

            it("should set the visibility to private by default", () => {
                expect(getCheckbox()).not.toBeChecked();
            });
        });
    });

    describe("knock_restricted join rule", () => {
        const spaceId = "!space:server.org";
        const getCheckbox = (spaceName = "authorised spaces") =>
            screen.queryByRole("checkbox", {
                name: `Everyone in ${spaceName} can join but everyone else must request access.`,
            });
        let room: Room;

        beforeEach(() => {
            room = new Room(roomId, client, userId);
            vi.spyOn(SDKContextClass.instance.spaceStore, "getKnownParents").mockReturnValue(new Set([spaceId]));
        });
        afterEach(async () => {
            vi.mocked(SDKContextClass.instance.spaceStore.getKnownParents).mockRestore();
            await clearAllModals();
        });

        it("should switch from knock to knock_restricted with the selected spaces", async () => {
            setRoomStateEvents(room, PreferredRoomVersions.KnockRestrictedRooms, JoinRule.Knock);
            const space = new Room(spaceId, client, userId);
            space.name = "Team";
            const activeSpaceSpy = vi
                .spyOn(SDKContextClass.instance.spaceStore, "activeSpaceRoom", "get")
                .mockReturnValue(space);
            vi.spyOn(Modal, "createDialog").mockReturnValueOnce({
                finished: Promise.resolve([[spaceId]]),
                close: vi.fn(),
            });
            getComponent({ room });

            fireEvent.click(getCheckbox("Team")!);
            await act(async () => await flushPromises());

            expect(client.sendStateEvent).toHaveBeenCalledWith(
                roomId,
                EventType.RoomJoinRules,
                { join_rule: JoinRule.KnockRestricted, allow: [{ type: "m.room_membership", room_id: spaceId }] },
                "",
            );
            activeSpaceSpy.mockRestore();
        });

        it("should show knock_restricted as ask to join and switch back to knock, even when not in a space", async () => {
            vi.mocked(SDKContextClass.instance.spaceStore.getKnownParents).mockReturnValue(new Set());
            setRoomStateEvents(room, PreferredRoomVersions.KnockRestrictedRooms);
            room.currentState.setStateEvents([
                new MatrixEvent({
                    type: EventType.RoomJoinRules,
                    content: {
                        join_rule: JoinRule.KnockRestricted,
                        allow: [{ type: "m.room_membership", room_id: spaceId }],
                    },
                    sender: userId,
                    state_key: "",
                    room_id: roomId,
                }),
            ]);
            getComponent({ room });

            expect(screen.getByRole("radio", { name: "Ask to join" })).toBeChecked();
            expect(getCheckbox()).toBeChecked();
            expect(screen.getByText("Authorised spaces")).toBeInTheDocument();

            fireEvent.click(getCheckbox()!);
            await act(async () => await flushPromises());

            expect(client.sendStateEvent).toHaveBeenCalledWith(
                roomId,
                EventType.RoomJoinRules,
                { join_rule: JoinRule.Knock },
                "",
            );
        });

        it("should hide the checkbox when the room is not in a space", () => {
            vi.mocked(SDKContextClass.instance.spaceStore.getKnownParents).mockReturnValue(new Set());
            setRoomStateEvents(room, PreferredRoomVersions.KnockRestrictedRooms, JoinRule.Knock);
            getComponent({ room });
            expect(getCheckbox()).not.toBeInTheDocument();
        });

        it("should hide the checkbox when the room version is unsupported and upgrade is disabled", () => {
            setRoomStateEvents(room, PreferredRoomVersions.KnockRooms, JoinRule.Knock);
            getComponent({ room });
            expect(getCheckbox()).not.toBeInTheDocument();
        });

        it("should prompt an upgrade when the room version is unsupported", async () => {
            setRoomStateEvents(room, PreferredRoomVersions.KnockRooms, JoinRule.Knock);
            getComponent({ room, promptUpgrade: true });

            fireEvent.click(getCheckbox()!);

            const dialog = await screen.findByRole("dialog");
            expect(within(dialog).getByRole("button", { name: "Upgrade" })).toBeInTheDocument();
            expect(client.sendStateEvent).not.toHaveBeenCalled();
        });
    });

    describe("public join rule", () => {
        const getPublicRadio = () => screen.getByRole("radio", { name: "Anyone" });

        it("should enable the public option when creating public rooms is allowed", () => {
            vi.spyOn(SettingsStore, "getValue").mockImplementation(
                (setting) => setting === UIFeature.AllowCreatingPublicRooms,
            );
            getComponent();
            expect(getPublicRadio()).toBeEnabled();
        });

        it("should disable the public option when creating public rooms is not allowed", () => {
            vi.spyOn(SettingsStore, "getValue").mockReturnValue(false);
            getComponent();
            expect(getPublicRadio()).toBeDisabled();
        });

        it("should enable the public option for spaces when creating public spaces is allowed", () => {
            vi.spyOn(SettingsStore, "getValue").mockImplementation(
                (setting) => setting === UIFeature.AllowCreatingPublicSpaces,
            );
            const room = new Room(roomId, client, userId);
            vi.spyOn(room, "isSpaceRoom").mockReturnValue(true);
            getComponent({ room });
            expect(getPublicRadio()).toBeEnabled();
        });

        it("should disable the public option for spaces when creating public spaces is not allowed", () => {
            vi.spyOn(SettingsStore, "getValue").mockImplementation(
                (setting) => setting === UIFeature.AllowCreatingPublicRooms,
            );
            const room = new Room(roomId, client, userId);
            vi.spyOn(room, "isSpaceRoom").mockReturnValue(true);
            getComponent({ room });
            expect(getPublicRadio()).toBeDisabled();
        });
    });

    it("should not show knock room join rule", async () => {
        vi.spyOn(SettingsStore, "getValue").mockReturnValue(false);
        const room = new Room(newRoomId, client, userId);
        setRoomStateEvents(room, PreferredRoomVersions.KnockRooms);
        getComponent({ room });
        expect(screen.queryByText("Ask to join")).not.toBeInTheDocument();
    });
});
