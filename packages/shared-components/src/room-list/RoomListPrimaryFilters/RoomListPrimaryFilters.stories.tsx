/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../.storybook/preview";
import React from "react";
import { fn } from "storybook/test";

import { RoomListPrimaryFilters } from "./RoomListPrimaryFilters";
import type { FilterId } from "./useVisibleFilters";

const meta = preview.meta({
    title: "Room List/RoomListPrimaryFilters",
    component: RoomListPrimaryFilters,
    tags: ["autodocs"],
    args: {
        onToggleFilter: fn(),
    },
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/vlmt46QDdE4dgXDiyBJXqp/ER-33-Left-Panel-2025?node-id=98-1979&t=vafb4zoYMNLRuAbh-4",
        },
    },
});
// All available filter IDs
const allFilterIds: FilterId[] = ["unread", "people", "rooms", "mentions", "invites"];

// Subset of filters for narrow container tests
const fewFilterIds: FilterId[] = ["people", "rooms", "unread"];

export const Default = meta.story({
    args: {
        filterIds: allFilterIds,
    },
});

export const PeopleSelected = meta.story({
    args: {
        filterIds: allFilterIds,
        activeFilterId: "people",
    },
});

export const NoFilters = meta.story({
    args: {
        filterIds: [],
    },
});

/**
 * Narrow container that causes filters to wrap.
 * The chevron button should appear to expand/collapse the filter list.
 */
export const NarrowContainer = meta.story({
    args: {
        filterIds: fewFilterIds,
    },
    decorators: [
        (Story) => (
            <div
                style={{
                    width: "170px",
                    border: "1px dashed var(--cpd-color-border-interactive-secondary)",
                }}
            >
                <Story />
            </div>
        ),
    ],
});

/**
 * Narrow container with active filter that would wrap.
 * When collapsed, the active filter should move to the front.
 */
export const NarrowWithActiveWrappingFilter = meta.story({
    args: {
        filterIds: fewFilterIds,
        activeFilterId: "unread",
    },
    decorators: [
        (Story) => (
            <div
                style={{
                    width: "170px",
                    border: "1px dashed var(--cpd-color-border-interactive-secondary)",
                }}
            >
                <Story />
            </div>
        ),
    ],
});
