/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React from "react";
import { PinnedMessageBadge } from "./PinnedMessageBadge";

const meta = preview.meta({
    title: "Timeline/Timeline Event/PinnedMessageBadge",
    component: PinnedMessageBadge,
    args: {
        "aria-describedby": "event-tile-description",
        "tabIndex": 0,
    },
    tags: ["autodocs"],
});

export const Default = meta.story();

/** The event footer is a flex row, so the reactions next to the badge squeeze it when space is short. */
export const InNarrowFooter = meta.story({
    decorators: [
        (Story) => (
            <div style={{ display: "flex", alignItems: "center", width: "120px" }}>
                <Story />
                <span>Reactions that take up the rest of the footer</span>
            </div>
        ),
    ],
});
