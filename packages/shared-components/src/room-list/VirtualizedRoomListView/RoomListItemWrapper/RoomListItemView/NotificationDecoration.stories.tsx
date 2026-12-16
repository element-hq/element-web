/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../.storybook/preview";
import React from "react";

import { NotificationDecoration, type NotificationDecorationProps } from "./NotificationDecoration";

const defaultProps: NotificationDecorationProps = {
    hasAnyNotificationOrActivity: false,
    isUnsentMessage: false,
    invited: false,
    isMention: false,
    isActivityNotification: false,
    isNotification: false,
    hasUnreadCount: false,
    count: 0,
    muted: false,
};

const meta = preview.meta({
    title: "Room List/NotificationDecoration",
    component: NotificationDecoration,
    tags: ["autodocs"],
    decorators: [
        (Story) => (
            <div
                style={{
                    padding: "16px",
                    backgroundColor: "var(--cpd-color-bg-canvas-default)",
                }}
            >
                <Story />
            </div>
        ),
    ],
    args: defaultProps,
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/vlmt46QDdE4dgXDiyBJXqp/ER-33-Left-Panel?node-id=101-13062",
        },
    },
});
export const NoNotification = meta.story();

export const UnsentMessage = meta.story({
    args: {
        hasAnyNotificationOrActivity: true,
        isUnsentMessage: true,
    },
});

export const VideoCall = meta.story({
    args: {
        hasAnyNotificationOrActivity: true,
        callType: "video",
    },
});

export const VoiceCall = meta.story({
    args: {
        hasAnyNotificationOrActivity: true,
        callType: "voice",
    },
});

export const Invited = meta.story({
    args: {
        hasAnyNotificationOrActivity: true,
        invited: true,
    },
});

export const Mention = meta.story({
    args: {
        hasAnyNotificationOrActivity: true,
        isMention: true,
    },
});

export const MentionWithCount = meta.story({
    args: {
        hasAnyNotificationOrActivity: true,
        isMention: true,
        count: 5,
    },
});

export const NotificationWithCount = meta.story({
    args: {
        hasAnyNotificationOrActivity: true,
        isNotification: true,
        count: 3,
    },
});

export const ActivityIndicator = meta.story({
    args: {
        hasAnyNotificationOrActivity: true,
        isActivityNotification: true,
    },
});

export const Muted = meta.story({
    args: {
        muted: true,
    },
});

export const MutedWithoutActivity = meta.story({
    args: {
        hasAnyNotificationOrActivity: false,
        muted: true,
    },
});

export const VideoCallWithoutActivity = meta.story({
    args: {
        hasAnyNotificationOrActivity: false,
        callType: "video",
    },
});
