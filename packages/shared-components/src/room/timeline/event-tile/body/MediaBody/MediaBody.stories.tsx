/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import { MediaBody } from "./MediaBody";

const meta = preview.meta({
    title: "Timeline/Timeline Body/MediaBody",
    component: MediaBody,
    tags: ["autodocs"],
    args: {
        children: "Media content goes here",
    },
});

export const Default = meta.story();
