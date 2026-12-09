/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { ClientEvent, type MatrixClient, ProfileKeyTimezone, RoomMember, User } from "matrix-js-sdk/src/matrix";
import { waitFor } from "test-utils-rtl";
import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi, type MockedObject } from "vitest";
import { copyPlainTextToClipboard } from "@element-hq/element-web-shared-utils";
import { getMockClientWithEventEmitter, mockClientMethodsUser, tearDownAfterTest } from "test-utils";

import { UserInfoHeaderViewModel } from "./UserInfoHeaderViewModel";
import Modal from "../../../Modal";
import ImageView from "../../../components/views/elements/ImageView";
import SdkConfig from "../../../SdkConfig";
import SettingsStore from "../../../settings/SettingsStore";

vi.mock("@element-hq/element-web-shared-utils", async (importOriginal) => ({
    ...(await importOriginal()),
    copyPlainTextToClipboard: vi.fn().mockResolvedValue(true),
}));

const roomId = "!room:example.org";
const aliceId = "@alice:example.org";
const bobId = "@bob:example.org";
const avatarMxc = "mxc://example.org/avatar";

describe("UserInfoHeaderViewModel", () => {
    let client: MockedObject<MatrixClient>;
    let featureUserStatus: boolean;
    let showTwelveHour: boolean;

    beforeEach(() => {
        featureUserStatus = false;
        showTwelveHour = false;
        const realGetValue = SettingsStore.getValue;
        vi.spyOn(SettingsStore, "getValue").mockImplementation((name, ...args): any => {
            if (name === "feature_user_status") return featureUserStatus;
            if (name === "showTwelveHourTimestamps") return showTwelveHour;
            return realGetValue(name, ...args);
        });

        client = getMockClientWithEventEmitter({
            ...mockClientMethodsUser(),
            baseUrl: "https://example.org",
            mxcUrlToHttp: vi.fn().mockReturnValue("https://example.org/full-size-avatar"),
            doesServerSupportExtendedProfiles: vi.fn().mockResolvedValue(true),
            getExtendedProfile: vi.fn().mockResolvedValue({}),
            getExtendedProfileProperty: vi.fn().mockResolvedValue(undefined),
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    function makeMember(userId = aliceId, displayName = "Alice"): RoomMember {
        const member = new RoomMember(roomId, userId);
        member.rawDisplayName = displayName;
        member.name = displayName;
        return member;
    }

    function makeViewModel(member: User | RoomMember = makeMember(), compactAvatar = false): UserInfoHeaderViewModel {
        return tearDownAfterTest(new UserInfoHeaderViewModel({ member, matrixClient: client, compactAvatar }));
    }

    describe("snapshot", () => {
        it("is built from a room member", () => {
            const member = makeMember();
            vi.spyOn(member, "getMxcAvatarUrl").mockReturnValue(avatarMxc);

            const snapshot = makeViewModel(member, true).getSnapshot();

            expect(snapshot).toMatchObject({ userId: aliceId, displayName: "Alice", compactAvatar: true });
            expect(snapshot.avatarUrl).toContain("/thumbnail/example.org/avatar");
            expect(snapshot.avatarUrl).toContain("width=120");
        });

        it("is built from a user", () => {
            const user = new User(aliceId);
            user.rawDisplayName = "Alice";
            user.avatarUrl = avatarMxc;

            const snapshot = makeViewModel(user).getSnapshot();

            expect(snapshot).toMatchObject({ userId: aliceId, displayName: "Alice", presence: { state: "unknown" } });
            expect(snapshot.avatarUrl).toContain("/thumbnail/example.org/avatar");
        });

        it("has no avatar URL when the member has no avatar", () => {
            expect(makeViewModel().getSnapshot().avatarUrl).toBeUndefined();
        });

        it("falls back to the user ID when there is no display name", () => {
            expect(makeViewModel(new User(bobId)).getSnapshot().displayName).toBe(bobId);
        });
    });

    describe("presence", () => {
        it.each([
            ["online", "online"],
            ["unavailable", "idle"],
            ["offline", "offline"],
            ["busy", "busy"],
            ["org.matrix.msc3026.busy", "busy"],
            ["io.element.unreachable", "unreachable"],
            ["something-else", "unknown"],
        ])("maps %s to %s", (presence, state) => {
            const member = makeMember();
            member.user = new User(aliceId);
            member.user.presence = presence;
            member.user.lastActiveAgo = 5000;
            member.user.currentlyActive = true;

            expect(makeViewModel(member).getSnapshot().presence).toEqual({
                state,
                lastActiveAgo: 5000,
                currentlyActive: true,
            });
        });

        it("is unknown when the member's user has not been loaded", () => {
            expect(makeViewModel().getSnapshot().presence).toEqual({ state: "unknown" });
        });

        it("is hidden when presence is disabled for the homeserver", () => {
            SdkConfig.add({ enable_presence_by_hs_url: { [client.baseUrl]: false } });
            onTestFinished(() => SdkConfig.reset());

            expect(makeViewModel().getSnapshot().presence).toBeUndefined();
        });
    });

    describe("actions", () => {
        it("opens the full size avatar in a lightbox when the avatar is clicked", () => {
            const createDialog = vi.spyOn(Modal, "createDialog");
            const member = makeMember();
            vi.spyOn(member, "getMxcAvatarUrl").mockReturnValue(avatarMxc);

            makeViewModel(member).onAvatarClick();

            expect(createDialog).toHaveBeenCalledWith(
                ImageView,
                { src: "https://example.org/full-size-avatar", name: "Alice" },
                "mx_Dialog_lightbox",
                undefined,
                true,
            );
        });

        it("does nothing when the member has no avatar", () => {
            const createDialog = vi.spyOn(Modal, "createDialog");

            makeViewModel().onAvatarClick();

            expect(createDialog).not.toHaveBeenCalled();
        });

        it("does nothing when the avatar has no HTTP URL", () => {
            const createDialog = vi.spyOn(Modal, "createDialog");
            // Mocking the client here, not reading a media URL, so the Media helper doesn't apply.
            // eslint-disable-next-line no-restricted-properties
            client.mxcUrlToHttp.mockReturnValue(null);
            const member = makeMember();
            vi.spyOn(member, "getMxcAvatarUrl").mockReturnValue(avatarMxc);

            makeViewModel(member).onAvatarClick();

            expect(createDialog).not.toHaveBeenCalled();
        });

        it("copies the user ID", async () => {
            await expect(makeViewModel().copyUserId()).resolves.toBe(true);
            expect(copyPlainTextToClipboard).toHaveBeenCalledWith(aliceId);
        });
    });

    describe("status", () => {
        it("is not fetched when the feature is disabled", async () => {
            client.getExtendedProfileProperty.mockResolvedValue({ emoji: "🐎", text: "on a horse" });
            const vm = makeViewModel();

            await waitFor(() => expect(client.getExtendedProfile).toHaveBeenCalled());
            expect(client.getExtendedProfileProperty).not.toHaveBeenCalled();
            expect(vm.getSnapshot().status).toBeUndefined();
        });

        it("is fetched, and fetched again when the user's profile changes", async () => {
            featureUserStatus = true;
            client.getExtendedProfileProperty.mockResolvedValue({ emoji: "🐎", text: "on a horse" });
            const vm = makeViewModel();
            await waitFor(() => expect(vm.getSnapshot().status).toEqual({ emoji: "🐎", text: "on a horse" }));

            client.getExtendedProfileProperty.mockResolvedValue({ emoji: "😵", text: "off a horse" });
            client.emit(ClientEvent.UserProfileUpdate, bobId, {});
            client.emit(ClientEvent.UserProfileUpdate, aliceId, {});

            await waitFor(() => expect(vm.getSnapshot().status).toEqual({ emoji: "😵", text: "off a horse" }));
        });
    });

    describe("timezone", () => {
        it("shows the user's local time", async () => {
            client.getExtendedProfile.mockResolvedValue({ [ProfileKeyTimezone]: "Europe/London" });
            const vm = makeViewModel();

            await waitFor(() => expect(vm.getSnapshot().timezone?.timezone).toBe("Europe/London"));
            expect(vm.getSnapshot().timezone?.friendly).toMatch(/\d\d:\d\d/);
        });

        it("is not shown when the user has no timezone", async () => {
            const vm = makeViewModel();

            await waitFor(() => expect(client.getExtendedProfile).toHaveBeenCalledWith(aliceId));
            expect(vm.getSnapshot().timezone).toBeUndefined();
        });

        it("refreshes the local time at the start of each minute", async () => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
            vi.setSystemTime(new Date(Date.UTC(2026, 0, 15, 9, 41, 30)));
            client.getExtendedProfile.mockResolvedValue({ [ProfileKeyTimezone]: "UTC" });
            const vm = makeViewModel();
            await vi.waitFor(() => expect(vm.getSnapshot().timezone?.friendly).toContain("09:41"));

            await vi.advanceTimersByTimeAsync(30 * 1000);

            expect(vm.getSnapshot().timezone?.friendly).toContain("09:42");
        });

        it("reformats the local time when the 12-hour clock setting changes", async () => {
            const watchSetting = vi.spyOn(SettingsStore, "watchSetting");
            client.getExtendedProfile.mockResolvedValue({ [ProfileKeyTimezone]: "UTC" });
            const vm = makeViewModel();
            await waitFor(() => expect(vm.getSnapshot().timezone).toBeDefined());
            expect(vm.getSnapshot().timezone?.friendly).not.toMatch(/AM|PM/i);

            showTwelveHour = true;
            const onChange = watchSetting.mock.calls.find(([name]) => name === "showTwelveHourTimestamps")![2];
            onChange("showTwelveHourTimestamps", null, "device" as any, true, true);

            expect(vm.getSnapshot().timezone?.friendly).toMatch(/AM|PM/i);
        });

        it("stops refreshing the local time once disposed", async () => {
            const unwatchSetting = vi.spyOn(SettingsStore, "unwatchSetting");
            const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
            client.getExtendedProfile.mockResolvedValue({ [ProfileKeyTimezone]: "UTC" });
            const vm = new UserInfoHeaderViewModel({
                member: makeMember(),
                matrixClient: client,
                compactAvatar: false,
            });
            await waitFor(() => expect(vm.getSnapshot().timezone).toBeDefined());

            vm.dispose();

            expect(unwatchSetting).toHaveBeenCalled();
            expect(clearTimeoutSpy).toHaveBeenCalled();
        });
    });

    describe("setMember", () => {
        it("updates the snapshot without fetching again for the same user", async () => {
            const vm = makeViewModel();
            await waitFor(() => expect(client.getExtendedProfile).toHaveBeenCalledTimes(1));

            vm.setMember(makeMember(aliceId, "Alice Liddell"));

            expect(vm.getSnapshot().displayName).toBe("Alice Liddell");
            expect(client.getExtendedProfile).toHaveBeenCalledTimes(1);
        });

        it("resets and fetches the profile again for a different user", async () => {
            client.getExtendedProfile.mockResolvedValue({ [ProfileKeyTimezone]: "UTC" });
            const vm = makeViewModel();
            await waitFor(() => expect(vm.getSnapshot().timezone).toBeDefined());

            client.getExtendedProfile.mockResolvedValue({});
            vm.setMember(makeMember(bobId, "Bob"));

            expect(vm.getSnapshot()).toMatchObject({ userId: bobId, displayName: "Bob", timezone: undefined });
            await waitFor(() => expect(client.getExtendedProfile).toHaveBeenCalledWith(bobId));
        });

        it("ignores the member it already has", async () => {
            const member = makeMember();
            const vm = makeViewModel(member);
            const listener = vi.fn();
            vm.subscribe(listener);

            vm.setMember(member);

            expect(listener).not.toHaveBeenCalled();
        });
    });

    it("updates whether the avatar is compact", () => {
        const vm = makeViewModel();
        vm.setCompactAvatar(true);
        expect(vm.getSnapshot().compactAvatar).toBe(true);
    });
});
