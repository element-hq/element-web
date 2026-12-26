/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../.storybook/preview";
import React from "react";
import { fn } from "storybook/test";
import { PillInput } from "./PillInput";

const meta = preview.meta({
    title: "Core/PillInput",
    component: PillInput,
    tags: ["autodocs"],
    args: {
        children: (
            <>
                <div
                    style={{
                        minWidth: 162,
                        height: 24,
                        backgroundColor: "#ccc",
                        borderRadius: "99px",
                    }}
                />
                <div
                    style={{
                        minWidth: 162,
                        height: 24,
                        backgroundColor: "#ccc",
                        borderRadius: "99px",
                    }}
                />
            </>
        ),
        onChange: fn(),
        onRemoveChildren: fn(),
        inputProps: {
            "placeholder": "Type something...",
            "aria-label": "pill input",
        },
    },
});

export const Default = meta.story();
export const NoChild = meta.story({ args: { children: undefined } });
