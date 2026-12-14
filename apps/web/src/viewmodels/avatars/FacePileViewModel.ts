/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import {
    BaseViewModel,
    type FacePileViewModel as FacePileViewModelInterface,
    type FacePileViewSnapshot,
} from "@element-hq/web-shared-components";
import { type MatrixClient, type RoomMember } from "matrix-js-sdk/src/matrix";

import { MemberAvatarViewModel } from "./MemberAvatarViewModel";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { type ViewUserPayload } from "../../dispatcher/payloads/ViewUserPayload";

/**
 * Text shown by the face pile. All of it is optional.
 */
interface FacePileLabels {
    /**
     * Text shown after the avatars, e.g. a member count.
     */
    summary?: string;
    /**
     * Tooltip label for the whole face pile.
     */
    tooltipLabel?: string;
    /**
     * Tooltip caption, shown under the tooltip label or under each member's name.
     */
    tooltipCaption?: string;
    /**
     * Accessible label for the face pile.
     */
    ariaLabel?: string;
}

interface Props extends FacePileLabels {
    /**
     * The size of each avatar in the face-pile in pixels, eg: 20.
     */
    size: number;
    /**
     * The room members to show in the face-pile, in display order. All of them are shown.
     */
    members: RoomMember[];
    /**
     * Whether to show the "more members" icon after the avatars.
     */
    overflow?: boolean;
    /**
     * Whether to show each member's name in a tooltip. Ignored when `tooltipLabel` is set.
     */
    showMemberTooltips?: boolean;
    /**
     * Whether clicking a member's avatar opens their user info. Ignored when `onClick` is set.
     */
    viewUserOnClick?: boolean;
    /**
     * Called when the face pile is clicked. When set, the face pile is a button.
     */
    onClick?: () => void;

    /**
     * MatrixClient object to access js-sdk.
     */
    cli: MatrixClient;
}

/**
 * View model for rendering face-piles.
 */
export class FacePileViewModel
    extends BaseViewModel<FacePileViewSnapshot, Props>
    implements FacePileViewModelInterface
{
    /**
     * Avatar view models for the members currently shown, keyed by user id.
     */
    private memberAvatarViewModels = new Map<string, MemberAvatarViewModel>();

    public constructor(props: Props) {
        super(props, {
            memberAvatarViewModels: [],
            overflow: props.overflow,
            summary: props.summary,
            tooltipLabel: props.tooltipLabel,
            tooltipCaption: props.tooltipCaption,
            ariaLabel: props.ariaLabel,
            showMemberTooltips: props.showMemberTooltips,
            ...FacePileViewModel.computeClickable(props),
        });
        this.disposables.track(() => {
            for (const vm of this.memberAvatarViewModels.values()) vm.dispose();
            this.memberAvatarViewModels.clear();
        });
        this.snapshot.merge({ memberAvatarViewModels: this.computeMemberAvatarViewModels() });
    }

    private static computeClickable(props: Props): Pick<FacePileViewSnapshot, "isClickable" | "isMemberClickable"> {
        return {
            isClickable: !!props.onClick,
            isMemberClickable: !props.onClick && !!props.viewUserOnClick,
        };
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
     * @param overflow Whether to show the "more members" icon after the avatars.
     */
    public setMembers(members: RoomMember[], overflow = false): void {
        this.props = { ...this.props, members, overflow };
        this.snapshot.merge({ memberAvatarViewModels: this.computeMemberAvatarViewModels(), overflow });
    }

    /**
     * Update the text shown by the face pile. Fields that are left out are cleared.
     */
    public setLabels({ summary, tooltipLabel, tooltipCaption, ariaLabel }: FacePileLabels): void {
        this.props = { ...this.props, summary, tooltipLabel, tooltipCaption, ariaLabel };
        this.snapshot.merge({ summary, tooltipLabel, tooltipCaption, ariaLabel });
    }

    /**
     * Set whether the face pile button is in its "on" state, e.g. the panel it opens is showing.
     */
    public setPressed(isPressed: boolean): void {
        this.snapshot.merge({ isPressed });
    }

    /**
     * Set the handler called when the face pile is clicked. When set, the face pile is a button.
     */
    public setOnClick(onClick?: () => void): void {
        this.props = { ...this.props, onClick };
        this.snapshot.merge(FacePileViewModel.computeClickable(this.props));
    }

    public onClick = (): void => {
        this.props.onClick?.();
    };

    public onMemberClick = (userId: string): void => {
        const member = this.props.members.find((m) => m.userId === userId);
        if (!member) return;
        defaultDispatcher.dispatch<ViewUserPayload>({ action: Action.ViewUser, member });
    };
}
