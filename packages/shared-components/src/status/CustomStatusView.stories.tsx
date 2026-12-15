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
