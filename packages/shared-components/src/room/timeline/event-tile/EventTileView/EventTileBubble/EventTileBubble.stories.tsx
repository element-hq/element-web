/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React from "react";
import { LockSolidIcon, ErrorSolidIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import { EventTileBubble } from "./EventTileBubble";

const meta = preview.meta({
    title: "Timeline/Timeline Event/EventTileBubble",
    component: EventTileBubble,
    tags: ["autodocs"],
    args: {
        icon: <ErrorSolidIcon />,
        title: "Title goes here",
        subtitle: "Subtitle goes here",
        className: "custom-class",
    },
});

export const Default = meta.story();

export const HasLockSolidIcon = meta.story({
    args: {
        className: undefined,
        icon: <LockSolidIcon />,
        children: undefined,
    },
});

export const HasChildren = meta.story({
    args: {
        className: undefined,
        children: <div>children</div>,
    },
});

export const IsCryptoEventBubble = meta.story({
    args: {
        className: undefined,
        icon: <LockSolidIcon />,
        title: "Encryption enabled",
        subtitle: "Messages here are end-to-end encrypted. Verify XYZ in their profile - tap on their profile picture.",
    },
});
