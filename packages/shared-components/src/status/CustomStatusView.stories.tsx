/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../.storybook/preview";
import { fn } from "storybook/test";

import { CustomStatusView } from "./CustomStatusView";

const meta = preview.meta({
    title: "Status/CustomStatusView",
    component: CustomStatusView,
    tags: ["autodocs"],
    args: {
        onSave: fn(),
        onCancel: fn(),
    },
});

export const Default = meta.story();

/** The emoji button keeps its hovered look while its picker is open. */
export const EmojiPickerOpen = meta.story({
    parameters: {
        a11y: {
            config: {
                rules: [
                    // The picker's category tabs aren't valid children of the menu it opens in
                    { id: "aria-required-children", enabled: false },
                    // The open picker hides the form behind it
                    { id: "aria-hidden-focus", enabled: false },
                ],
            },
        },
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Choose Emoji" }));
    },
});
