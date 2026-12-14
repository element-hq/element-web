/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { BaseViewModel, type FacePileViewSnapshot } from "@element-hq/web-shared-components";
import { type MatrixClient, type RoomMember } from "matrix-js-sdk/src/matrix";

import { MemberAvatarViewModel } from "./MemberAvatarViewModel";

interface Props {
    /**
     * The size of each avatar in the face-pile in pixels, eg: 20.
     */
    size: number;
    /**
     * The room members to show in the face-pile, in display order. All of them are shown.
     */
    members: RoomMember[];

    /**
     * MatrixClient object to access js-sdk.
     */
    cli: MatrixClient;
}

/**
 * View model for rendering face-piles.
 */
export class FacePileViewModel extends BaseViewModel<FacePileViewSnapshot, Props> {
    /**
     * Avatar view models for the members currently shown, keyed by user id.
     */
    private memberAvatarViewModels = new Map<string, MemberAvatarViewModel>();

    public constructor(props: Props) {
        super(props, { memberAvatarViewModels: [] });
        this.disposables.track(() => {
            for (const vm of this.memberAvatarViewModels.values()) vm.dispose();
            this.memberAvatarViewModels.clear();
        });
        this.snapshot.merge({ memberAvatarViewModels: this.computeMemberAvatarViewModels() });
    }

    /**
     * Build the avatar view models for the current members, reusing existing ones where the member is unchanged
     * and disposing the ones for members who are no longer shown.
     */
    private computeMemberAvatarViewModels(): MemberAvatarViewModel[] {
        const previous = this.memberAvatarViewModels;
        const next = new Map<string, MemberAvatarViewModel>();
        for (const member of this.props.members) {
            const existing = previous.get(member.userId);
            if (existing && existing.member === member) {
                next.set(member.userId, existing);
                previous.delete(member.userId);
            } else {
                next.set(
                    member.userId,
                    new MemberAvatarViewModel({ size: this.props.size, member, cli: this.props.cli }),
                );
            }
        }
        for (const vm of previous.values()) vm.dispose();
        this.memberAvatarViewModels = next;
        return Array.from(next.values());
    }

    /**
     * Update the room members shown in the face-pile.
     * @param members The room members to show, in display order.
     */
    public setMembers(members: RoomMember[]): void {
        this.props = { ...this.props, members };
        this.snapshot.merge({ memberAvatarViewModels: this.computeMemberAvatarViewModels() });
    }
}
