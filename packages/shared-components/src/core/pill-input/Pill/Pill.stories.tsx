/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../.storybook/preview";
import React from "react";
import { fn } from "storybook/test";
import { Pill } from "./Pill";

const meta = preview.meta({
    title: "Core/Pill",
    component: Pill,
    tags: ["autodocs"],
    args: {
        label: "Pill",
        children: (
            <div
                style={{
                    width: 20,
                    height: 20,
                    borderRadius: "100%",
                    backgroundColor: "#ccc",
                }}
            />
        ),
        onClick: fn(),
    },
});

export const Default = meta.story();
export const WithoutCloseButton = meta.story({
    args: {
        onClick: undefined,
    },
});
