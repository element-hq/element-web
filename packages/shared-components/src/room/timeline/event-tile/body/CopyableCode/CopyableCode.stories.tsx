/*
Copyright 2026 Rick van Hattem

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { CopyableCode, type CopyableCodeProps } from "./CopyableCode";

const onCopy: CopyableCodeProps["onCopy"] = fn(async () => true);

const meta = {
    title: "Timeline/Timeline Body/CopyableCode",
    component: CopyableCode,
    tags: ["autodocs"],
    args: {
        code: "482913",
        children: "482 913",
        onCopy,
    },
    decorators: [
        (Story) => (
            <div>
                Your verification code is <Story />, thanks
            </div>
        ),
    ],
} satisfies Meta<typeof CopyableCode>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Plain text until the pointer or the keyboard focus is on it. */
export const Default: Story = {};

export const Focused: Story = {
    play: async ({ canvasElement }) => {
        await userEvent.tab();
        await expect(within(canvasElement.ownerDocument.body).findByRole("tooltip")).resolves.toBeInTheDocument();
    },
};

/** For messages with many codes, where a tab stop for each would get in the way. */
export const WithoutButton: Story = {
    args: {
        hasButton: false,
    },
};
