/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../.storybook/preview";

import { UserStatusIconView, type UserStatusIconViewModel } from "./UserStatusIconView";
import { MockViewModel } from "../core/viewmodel/MockViewModel";

const meta = preview.meta({
    title: "Status/UserStatusIconView",
    component: UserStatusIconView,
    tags: ["autodocs"],
    args: {
        vm: new MockViewModel({
            status: { emoji: "🐎", text: "on a horse" },
        }) as UserStatusIconViewModel,
    },
});

export const Default = meta.story();

export const NoStatus = meta.story({
    args: {
        vm: new MockViewModel({ status: undefined }) as UserStatusIconViewModel,
    },
});
