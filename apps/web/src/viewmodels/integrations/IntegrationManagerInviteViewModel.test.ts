/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, beforeEach, vi } from "vitest";
import { HistoryVisibility, RoomStateEvent, type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { mkStubRoom, stubClient, tearDownAfterTest } from "test-utils";

import { IntegrationManagerInviteViewModel } from "./IntegrationManagerInviteViewModel";

const ROOM_ID = "!room:example.org";
const BOT_ID = "@bot:example.org";

describe("IntegrationManagerInviteViewModel", () => {
    const onFinished = vi.fn();
    let client: MatrixClient;
    let room: Room;

    beforeEach(() => {
        client = stubClient();
        room = mkStubRoom(ROOM_ID, "Team room", client);
        room.getHistoryVisibility = vi.fn().mockReturnValue(HistoryVisibility.Shared);
        onFinished.mockClear();
    });

    /** Sets whether the room is encrypted, according to its state and to the crypto store. */
    function setEncrypted({ state, cryptoStore }: { state: boolean; cryptoStore: boolean }): void {
        vi.mocked(room.hasEncryptionStateEvent).mockReturnValue(state);
        vi.mocked(client.getCrypto()!.isEncryptionEnabledInRoom).mockResolvedValue(cryptoStore);
    }

    function createViewModel(): IntegrationManagerInviteViewModel {
        return tearDownAfterTest(new IntegrationManagerInviteViewModel({ client, room, userId: BOT_ID, onFinished }));
    }

    async function waitForLoad(vm: IntegrationManagerInviteViewModel): Promise<void> {
        await vi.waitFor(() => expect(vm.getSnapshot().loading).toBe(false));
    }

    it("names the invitee and the room, and is loading at first", () => {
        const vm = createViewModel();
        expect(vm.getSnapshot()).toEqual({
            userId: BOT_ID,
            roomName: "Team room",
            sharesHistory: true,
            encrypted: false,
            loading: true,
        });
    });

    it("shows the invitee's profile once loaded", async () => {
        vi.mocked(client.getProfileInfo).mockResolvedValue({
            displayname: "Helpful Bot",
            avatar_url: "mxc://example.org/avatar",
        });
        const vm = createViewModel();
        await waitForLoad(vm);

        expect(client.getProfileInfo).toHaveBeenCalledWith(BOT_ID);
        expect(vm.getSnapshot().displayName).toBe("Helpful Bot");
        expect(vm.getSnapshot().avatarUrl).toContain("example.org/avatar");
    });

    it("names the invitee by their Matrix ID when their profile cannot be loaded", async () => {
        vi.mocked(client.getProfileInfo).mockRejectedValue(new Error("Not found"));
        const vm = createViewModel();
        await waitForLoad(vm);

        expect(vm.getSnapshot().displayName).toBeUndefined();
        expect(vm.getSnapshot().avatarUrl).toBeUndefined();
    });

    it.each([HistoryVisibility.Shared, HistoryVisibility.WorldReadable])(
        "shares history when the history visibility is %s",
        (visibility) => {
            vi.mocked(room.getHistoryVisibility).mockReturnValue(visibility);
            expect(createViewModel().getSnapshot().sharesHistory).toBe(true);
        },
    );

    it.each([HistoryVisibility.Invited, HistoryVisibility.Joined])(
        "does not share history when the history visibility is %s",
        (visibility) => {
            vi.mocked(room.getHistoryVisibility).mockReturnValue(visibility);
            expect(createViewModel().getSnapshot().sharesHistory).toBe(false);
        },
    );

    it("knows the room is encrypted from its state before loading", async () => {
        setEncrypted({ state: true, cryptoStore: true });
        const vm = createViewModel();
        expect(vm.getSnapshot().encrypted).toBe(true);

        await waitForLoad(vm);
        expect(vm.getSnapshot().encrypted).toBe(true);
    });

    it("knows the room is encrypted when the crypto store says so, even if its state does not", async () => {
        setEncrypted({ state: false, cryptoStore: true });
        const vm = createViewModel();
        await waitForLoad(vm);

        expect(vm.getSnapshot().encrypted).toBe(true);
    });

    it("treats the room as encrypted when it cannot tell whether it is", async () => {
        vi.mocked(client.getCrypto()!.isEncryptionEnabledInRoom).mockRejectedValue(new Error("No crypto"));
        const vm = createViewModel();
        await waitForLoad(vm);

        expect(vm.getSnapshot().encrypted).toBe(true);
    });

    it("knows the room is unencrypted", async () => {
        setEncrypted({ state: false, cryptoStore: false });
        const vm = createViewModel();
        await waitForLoad(vm);

        expect(vm.getSnapshot().encrypted).toBe(false);
    });

    it("does not update once disposed", async () => {
        let resolveProfile!: (profile: { displayname: string }) => void;
        vi.mocked(client.getProfileInfo).mockReturnValue(new Promise((resolve) => (resolveProfile = resolve)));
        const vm = createViewModel();
        vm.dispose();

        resolveProfile({ displayname: "Helpful Bot" });
        await new Promise((resolve) => setTimeout(resolve));
        expect(vm.getSnapshot().loading).toBe(true);
        expect(vm.getSnapshot().displayName).toBeUndefined();
    });

    it("finishes confirmed when the user invites, saying they were warned that history is shared", () => {
        createViewModel().invite();
        expect(onFinished).toHaveBeenCalledWith(true, true);
    });

    it("finishes confirmed when the user invites, saying they were not warned when history is not shared", () => {
        vi.mocked(room.getHistoryVisibility).mockReturnValue(HistoryVisibility.Joined);
        createViewModel().invite();
        expect(onFinished).toHaveBeenCalledWith(true, false);
    });

    it("finishes declined when the user cancels", () => {
        createViewModel().cancel();
        expect(onFinished).toHaveBeenCalledWith(false);
    });

    describe("when the room's state changes while open", () => {
        /** Changes the room's history visibility, as a sync from the homeserver would. */
        function changeVisibility(visibility: HistoryVisibility): void {
            vi.mocked(room.getHistoryVisibility).mockReturnValue(visibility);
            room.emit(RoomStateEvent.Update, room.currentState);
        }

        beforeEach(() => {
            vi.mocked(room.getHistoryVisibility).mockReturnValue(HistoryVisibility.Invited);
        });

        it("warns once history becomes shared, and stops once it no longer is", () => {
            const vm = createViewModel();
            expect(vm.getSnapshot().sharesHistory).toBe(false);

            changeVisibility(HistoryVisibility.Shared);
            expect(vm.getSnapshot().sharesHistory).toBe(true);

            changeVisibility(HistoryVisibility.Invited);
            expect(vm.getSnapshot().sharesHistory).toBe(false);
        });

        it("says whether the user was warned as of when they invited, not as of when it opened", () => {
            const vm = createViewModel();
            changeVisibility(HistoryVisibility.Shared);
            vm.invite();
            expect(onFinished).toHaveBeenCalledWith(true, true);
        });

        it("knows once the room becomes encrypted, even if the crypto store said it was not", async () => {
            setEncrypted({ state: false, cryptoStore: false });
            const vm = createViewModel();
            await waitForLoad(vm);
            expect(vm.getSnapshot().encrypted).toBe(false);

            vi.mocked(room.hasEncryptionStateEvent).mockReturnValue(true);
            room.emit(RoomStateEvent.Update, room.currentState);
            expect(vm.getSnapshot().encrypted).toBe(true);
        });

        it("still knows the room is encrypted if it became so while loading", async () => {
            let resolveCryptoStore!: (encrypted: boolean) => void;
            vi.mocked(client.getCrypto()!.isEncryptionEnabledInRoom).mockReturnValue(
                new Promise((resolve) => (resolveCryptoStore = resolve)),
            );
            const vm = createViewModel();

            vi.mocked(room.hasEncryptionStateEvent).mockReturnValue(true);
            room.emit(RoomStateEvent.Update, room.currentState);
            resolveCryptoStore(false);
            await waitForLoad(vm);
            expect(vm.getSnapshot().encrypted).toBe(true);
        });

        it("stops following the room's state once disposed", () => {
            const off = vi.spyOn(room, "off");
            const vm = createViewModel();

            vm.dispose();
            expect(off).toHaveBeenCalledWith(RoomStateEvent.Update, expect.any(Function));
            changeVisibility(HistoryVisibility.Shared);
            expect(vm.getSnapshot().sharesHistory).toBe(false);
        });
    });
});
