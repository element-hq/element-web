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
});
