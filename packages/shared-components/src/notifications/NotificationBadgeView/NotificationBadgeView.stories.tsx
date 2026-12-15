/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../.storybook/preview";
import React, { type JSX } from "react";
import { fn } from "storybook/test";
import { useMockedViewModel } from "../../core/viewmodel";
import { withViewDocs } from "../../../.storybook/withViewDocs";
import {
    NotificationBadgeView,
    type NotificationBadgeViewActions,
    type NotificationBadgeViewSnapshot,
} from "./NotificationBadgeView";

type WrapperProps = NotificationBadgeViewSnapshot & NotificationBadgeViewActions;

const NotificationBadgeViewWrapperImpl = ({ onClick, ...snapshotProps }: WrapperProps): JSX.Element => {
    const vm = useMockedViewModel(snapshotProps, {
        onClick: onClick ?? fn(),
    });

    return <NotificationBadgeView vm={vm} />;
};

const NotificationBadgeViewWrapper = withViewDocs(NotificationBadgeViewWrapperImpl, NotificationBadgeView);

const meta = preview.meta({
    title: "Notifications/NotificationBadgeView",
    component: NotificationBadgeViewWrapper,
    tags: ["autodocs"],
    args: {
        shouldRender: true,
        isVisible: true,
        isNotification: false,
        isHighlight: false,
        isKnocked: false,
        badgeType: "badge_2char",
        symbol: "3",
        isClickable: false,
        ariaLabel: undefined,
        tabIndex: undefined,
        showUnsentTooltip: false,
    },
});

export const Notification = meta.story();

export const Dot = meta.story({
    args: {
        badgeType: "dot",
        symbol: null,
        isNotification: true,
    },
});

export const Highlight = meta.story({
    args: {
        isHighlight: true,
        symbol: "!",
    },
});

export const Knocked = meta.story({
    args: {
        isKnocked: true,
        symbol: "!",
    },
});

export const Clickable = meta.story({
    args: {
        isClickable: true,
        ariaLabel: "Jump to first unread room",
        tabIndex: 0,
    },
});

export const WithTooltip = meta.story({
    args: {
        isHighlight: true,
        symbol: "!",
        showUnsentTooltip: true,
    },
});

export const Hidden = meta.story({
    args: {
        shouldRender: false,
    },
});
