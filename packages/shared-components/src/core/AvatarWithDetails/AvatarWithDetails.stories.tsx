/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../.storybook/preview";
import React from "react";

import { AvatarWithDetails } from "./AvatarWithDetails";

const meta = preview.meta({
    title: "Core/AvatarWithDetails",
    component: AvatarWithDetails,
    tags: ["autodocs"],
    args: {
        avatar: (
            <div
                style={{
                    width: 40,
                    height: 40,
                    backgroundColor: "#888",
                    borderRadius: "50%",
                }}
            />
        ),
        details: "Details about the avatar go here",
        title: "Room Name",
    },
});
export const Default = meta.story();
