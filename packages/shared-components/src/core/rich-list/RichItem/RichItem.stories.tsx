/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../.storybook/preview";
import React from "react";
import { fn } from "storybook/test";
import { RichItem } from "./RichItem";

const currentTimestamp = new Date("2025-03-09T12:00:00Z").getTime();

const meta = preview.meta({
    title: "Core/RichItem",
    component: RichItem,
    tags: ["autodocs"],
    args: {
        avatar: (
            <div
                style={{
                    width: 32,
                    height: 32,
                    backgroundColor: "#ccc",
                    borderRadius: "50%",
                }}
            />
        ),
        title: "Rich Item Title",
        description: "This is a description of the rich item.",
        timestamp: currentTimestamp,
        onClick: fn(),
    },
    beforeEach: () => {
        Date.now = () => new Date("2025-08-01T12:00:00Z").getTime();
    },
    parameters: {
        a11y: {
            context: "button",
        },
    },
    render: (args) => (
        <ul role="listbox" style={{ all: "unset", listStyle: "none" }}>
            <RichItem {...args} />
        </ul>
    ),
});

export const Default = meta.story();

export const Selected = meta.story({
    args: {
        selected: true,
    },
});

export const WithoutTimestamp = meta.story({
    args: {
        timestamp: undefined,
    },
});

export const Hover = meta.story({
    parameters: { pseudo: { hover: true } },
});

export const Separator = meta.story({
    render: (args) => (
        <ul role="listbox" style={{ all: "unset", listStyle: "none" }}>
            <RichItem {...args} />
            <RichItem {...args} />
        </ul>
    ),
});
