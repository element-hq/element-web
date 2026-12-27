/*
 * Copyright (c) 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../.storybook/preview";
import { HistoryVisibilityBadge } from "./HistoryVisibilityBadge";

const meta = preview.meta({
    title: "Room/HistoryVisibilityBadge",
    component: HistoryVisibilityBadge,
    tags: ["autodocs"],
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/IXcnmuaIwtm3F3vBuFCPUp/Room-History-Sharing?node-id=39-10758&t=MKC8KCGCpykDbrcX-1",
        },
    },
});
export const InvitedHistoryVisibility = meta.story({
    args: { historyVisibility: "invited" },
});
export const JoinedHistoryVisibility = meta.story({
    args: { historyVisibility: "joined" },
});
export const SharedHistoryVisibility = meta.story({
    args: { historyVisibility: "shared" },
});
export const WorldReadableHistoryVisibility = meta.story({
    args: { historyVisibility: "world_readable" },
});
