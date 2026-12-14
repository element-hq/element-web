/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type ComponentProps } from "react";
import { Avatar } from "@vector-im/compound-web";

import { useViewModel, type ViewModel } from "../viewmodel";

export interface MemberAvatarViewSnapshot {
    /**
     * The display name of this member.
     */
    name: string;
    /**
     * The mxid of this member.
     */
    id: string;
    /**
     * The avatar url.
     */
    url?: string;
    /**
     * Size of the avatar.
     */
    size: string;
    /**
     * Title passed to the avatar container (button or span).
     */
    title?: string;
}

export type MemberAvatarViewModel = ViewModel<MemberAvatarViewSnapshot>;

/**
 * Props for {@link MemberAvatarView}. Other button attributes and the ref are passed to the underlying avatar,
 * so it can be used as a tooltip trigger.
 */
interface MemberAvatarViewProps extends Omit<
    ComponentProps<typeof Avatar>,
    "id" | "name" | "src" | "size" | "onClick"
> {
    vm: MemberAvatarViewModel;

    /**
     * Additional class names for this component.
     */
    classNames?: string;

    /**
     * Called when the avatar is clicked. When set, the avatar is rendered as a button.
     */
    onClick?: () => void;
}

/**
 * View for rendering the avatar for a given member.
 */
export function MemberAvatarView({ vm, classNames, onClick, ...props }: MemberAvatarViewProps): React.ReactNode {
    const { name, id, url, size } = useViewModel(vm);

    return (
        <Avatar
            {...props}
            className={classNames}
            name={name}
            id={id}
            src={url}
            size={size}
            onClick={onClick ? () => onClick() : undefined}
        />
    );
}
