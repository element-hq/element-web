/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../.storybook/preview";
import { Clock } from "./Clock";

const meta = preview.meta({
    title: "Audio/Clock",
    component: Clock,
    tags: ["autodocs"],
    args: {
        seconds: 20,
    },
});

export const Default = meta.story();

export const LotOfSeconds = meta.story({
    args: {
        seconds: 99999999999999,
    },
});

export const SingleDigitMinutes = meta.story({
    args: {
        seconds: 100,
        minutesMinLength: 1,
    },
});
