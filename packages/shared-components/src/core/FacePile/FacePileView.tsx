/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, type KeyboardEvent, type MouseEvent } from "react";
import { AvatarStack, Tooltip } from "@vector-im/compound-web";
import { OverflowHorizontalIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import classNames from "classnames";

import { type MemberAvatarViewModel, MemberAvatarView } from "../MemberAvatar/MemberAvatarView";
import { useViewModel, type ViewModel } from "../viewmodel";
import styles from "./FacePileView.module.css";

export interface FacePileViewSnapshot {
    /**
     * The sub vms for the member avatars, in display order.
     */
    memberAvatarViewModels: MemberAvatarViewModel[];
    /**
     * Whether to show the "more members" icon after the avatars.
     */
    overflow?: boolean;
    /**
     * Text shown after the avatars, e.g. a member count.
     */
    summary?: string;
    /**
     * Tooltip label for the whole face pile. When set, per-member tooltips are not shown.
     */
    tooltipLabel?: string;
    /**
     * Tooltip caption, shown under the face pile tooltip label or under each member's name.
     */
    tooltipCaption?: string;
    /**
     * Whether to show each member's name in a tooltip. Ignored when `tooltipLabel` is set.
     */
    showMemberTooltips?: boolean;
    /**
     * Accessible label for the face pile.
     */
    ariaLabel?: string;
    /**
     * Whether the whole face pile is a button that calls `onClick`.
     */
    isClickable?: boolean;
    /**
     * Whether the face pile button is in its "on" state, e.g. the panel it opens is showing.
     * Only used when `isClickable` is set.
     */
    isPressed?: boolean;
    /**
     * Whether each member avatar is a button that calls `onMemberClick`.
     */
    isMemberClickable?: boolean;
}

export interface FacePileViewActions {
    /**
     * Called when the face pile is clicked, if `isClickable` is set.
     */
    onClick?: () => void;
    /**
     * Called when a member avatar is clicked, if `isMemberClickable` is set.
     * @param userId - The user id of the clicked member.
     */
    onMemberClick?: (userId: string) => void;
}

export type FacePileViewModel = ViewModel<FacePileViewSnapshot, FacePileViewActions>;

export interface FacePileViewProps {
    /**
     * The view model for the face pile.
     */
    vm: FacePileViewModel;
    /**
     * Additional class names, for positioning the face pile within its parent.
     */
    classNames?: string;
    /**
     * How the face pile looks.
     * - `default`: the avatars followed by the summary in secondary text.
     * - `pill`: a rounded button with a hover and pressed state, e.g. the member list button in the room header.
     * @default "default"
     */
    variant?: "default" | "pill";
}

/**
 * View that renders a row of overlapping member avatars, optionally followed by an overflow icon and a summary.
 * It can be a button as a whole, or each avatar can be its own button.
 */
export function FacePileView({ vm, classNames: className, variant = "default" }: FacePileViewProps): React.ReactNode {
    const {
        memberAvatarViewModels,
        overflow,
        summary,
        tooltipLabel,
        tooltipCaption,
        showMemberTooltips,
        ariaLabel,
        isClickable,
        isPressed,
        isMemberClickable,
    } = useViewModel(vm);
    // Keep showing the summary (e.g. a member count) while there are no members to show.
    if (memberAvatarViewModels.length === 0 && !summary) return null;

    const onMemberClick = isMemberClickable ? vm.onMemberClick : undefined;
    const avatars = memberAvatarViewModels.map((avatarVm) => {
        const { id, name } = avatarVm.getSnapshot();
        const avatar = (
            <MemberAvatarView key={id} vm={avatarVm} onClick={onMemberClick ? () => onMemberClick(id) : undefined} />
        );
        if (tooltipLabel || !showMemberTooltips) return avatar;
        return (
            <Tooltip key={id} label={name} caption={tooltipCaption}>
                {avatar}
            </Tooltip>
        );
    });

    const stack = (
        <AvatarStack className={styles.stack}>
            {avatars}
            {overflow && <OverflowHorizontalIcon className={styles.more} />}
        </AvatarStack>
    );

    const content = (
        <div
            data-testid="face-pile"
            className={classNames(styles.facePile, styles[variant], className, { [styles.clickable]: isClickable })}
            aria-label={ariaLabel}
            {...(isClickable ? getButtonProps(vm.onClick, isPressed) : { tabIndex: tooltipLabel ? 0 : undefined })}
        >
            {stack}
            {summary && <span className={styles.summary}>{summary}</span>}
        </div>
    );

    if (!tooltipLabel) return content;
    return (
        <Tooltip label={tooltipLabel} caption={tooltipCaption}>
            {content}
        </Tooltip>
    );
}

/**
 * Props that make the face pile behave as a toggle button.
 * The click does not bubble, so a clickable parent (e.g. the room header) does not also react to it.
 */
function getButtonProps(
    onClick: (() => void) | undefined,
    isPressed: boolean | undefined,
): JSX.IntrinsicElements["div"] {
    return {
        "role": "button",
        "tabIndex": 0,
        "aria-pressed": isPressed,
        "onClick": (e: MouseEvent) => {
            e.stopPropagation();
            onClick?.();
        },
        "onKeyDown": (e: KeyboardEvent) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            e.stopPropagation();
            onClick?.();
        },
    };
}
