/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import { it, describe, expect, vi } from "vitest";
import { mkRoomMember, stubClient, tearDownAfterTest } from "test-utils";

import { FacePileViewModel } from "./FacePileViewModel";
import { type MemberAvatarViewModel } from "./MemberAvatarViewModel";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";

describe("FacePileViewModel", () => {
    it("should compute the correct initial state", () => {
        const cli = stubClient();
        const members = [
            mkRoomMember("!my-room:m.org", "@alice:m.org"),
            mkRoomMember("!my-room:m.org", "@bob:m.org"),
            mkRoomMember("!my-room:m.org", "@jack:m.org"),
        ];
        const vm = new FacePileViewModel({
            cli,
            members,
            size: 20,
        });
        tearDownAfterTest(vm);
        expect(vm.getSnapshot().memberAvatarViewModels).toHaveLength(3);
    });

    it("should show every member it is given", () => {
        const cli = stubClient();
        const members = ["@a:m.org", "@b:m.org", "@c:m.org", "@d:m.org"].map((id) =>
            mkRoomMember("!my-room:m.org", id),
        );
        const vm = tearDownAfterTest(new FacePileViewModel({ cli, members, size: 20 }));
        expect(vm.getSnapshot().memberAvatarViewModels).toHaveLength(4);
    });

    it("should update on setMembers()", () => {
        const cli = stubClient();
        const alice = mkRoomMember("!my-room:m.org", "@alice:m.org");
        const bob = mkRoomMember("!my-room:m.org", "@bob:m.org");
        const vm = tearDownAfterTest(new FacePileViewModel({ cli, members: [alice, bob], size: 20 }));
        const [aliceVm, bobVm] = vm.getSnapshot().memberAvatarViewModels as MemberAvatarViewModel[];
        const disposeBob = vi.spyOn(bobVm, "dispose");

        vm.setMembers([alice, mkRoomMember("!my-room:m.org", "@jack:m.org")]);

        const avatarVms = vm.getSnapshot().memberAvatarViewModels;
        expect(avatarVms.map((avatarVm) => avatarVm.getSnapshot().id)).toEqual(["@alice:m.org", "@jack:m.org"]);
        // Alice is still shown, so her avatar view model is reused; Bob's is disposed.
        expect(avatarVms[0]).toBe(aliceVm);
        expect(disposeBob).toHaveBeenCalled();
    });

    it("should dispose the member avatar view models when disposed", () => {
        const cli = stubClient();
        const vm = new FacePileViewModel({ cli, members: [mkRoomMember("!my-room:m.org", "@alice:m.org")], size: 20 });
        const disposeAlice = vi.spyOn(vm.getSnapshot().memberAvatarViewModels[0] as MemberAvatarViewModel, "dispose");
        vm.dispose();
        expect(disposeAlice).toHaveBeenCalled();
    });

    it("should show the overflow icon only when asked", () => {
        const cli = stubClient();
        const alice = mkRoomMember("!my-room:m.org", "@alice:m.org");
        const vm = tearDownAfterTest(new FacePileViewModel({ cli, members: [alice], size: 20, overflow: true }));
        expect(vm.getSnapshot().overflow).toBe(true);

        vm.setMembers([alice]);
        expect(vm.getSnapshot().overflow).toBe(false);
    });

    it("should update its labels on setLabels()", () => {
        const cli = stubClient();
        const vm = tearDownAfterTest(
            new FacePileViewModel({
                cli,
                members: [],
                size: 20,
                summary: "1",
                tooltipLabel: "People",
                ariaLabel: "1 member",
            }),
        );
        expect(vm.getSnapshot()).toMatchObject({ summary: "1", tooltipLabel: "People", ariaLabel: "1 member" });

        vm.setLabels({ summary: "2", tooltipCaption: "Alice and Bob" });
        expect(vm.getSnapshot()).toMatchObject({
            summary: "2",
            tooltipLabel: undefined,
            tooltipCaption: "Alice and Bob",
            ariaLabel: undefined,
        });
    });

    it("should update its pressed state on setPressed()", () => {
        const vm = tearDownAfterTest(new FacePileViewModel({ cli: stubClient(), members: [], size: 20 }));
        expect(vm.getSnapshot().isPressed).toBeUndefined();
        vm.setPressed(true);
        expect(vm.getSnapshot().isPressed).toBe(true);
    });

    it("should be clickable as a whole when it has an onClick handler", () => {
        const onClick = vi.fn();
        const vm = tearDownAfterTest(
            new FacePileViewModel({ cli: stubClient(), members: [], size: 20, onClick, viewUserOnClick: true }),
        );
        // A click handler for the whole face pile takes over from clicks on each member.
        expect(vm.getSnapshot()).toMatchObject({ isClickable: true, isMemberClickable: false });
        vm.onClick();
        expect(onClick).toHaveBeenCalled();

        vm.setOnClick(undefined);
        expect(vm.getSnapshot()).toMatchObject({ isClickable: false, isMemberClickable: true });
        vm.onClick();
        expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("should view the user when a member is clicked", () => {
        const dispatch = vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
        const alice = mkRoomMember("!my-room:m.org", "@alice:m.org");
        const vm = tearDownAfterTest(
            new FacePileViewModel({ cli: stubClient(), members: [alice], size: 20, viewUserOnClick: true }),
        );
        expect(vm.getSnapshot().isMemberClickable).toBe(true);

        vm.onMemberClick("@alice:m.org");
        expect(dispatch).toHaveBeenCalledWith({ action: Action.ViewUser, member: alice });

        vm.onMemberClick("@unknown:m.org");
        expect(dispatch).toHaveBeenCalledTimes(1);
    });
});
