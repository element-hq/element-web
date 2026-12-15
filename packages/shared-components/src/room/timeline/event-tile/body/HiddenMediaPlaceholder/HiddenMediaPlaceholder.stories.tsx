/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React from "react";
import { fn } from "storybook/test";

import { withViewDocs } from "../../../../../../.storybook/withViewDocs";
import { HiddenMediaPlaceholder } from "./HiddenMediaPlaceholder";

const HiddenMediaPlaceholderWrapper = withViewDocs(HiddenMediaPlaceholder, HiddenMediaPlaceholder);

const meta = preview.meta({
    title: "Timeline/Timeline Body/HiddenMediaPlaceholder",
    component: HiddenMediaPlaceholderWrapper,
    tags: ["autodocs"],
    args: {
        children: "Show image",
        onClick: fn(),
        className: "",
    },
    decorators: [
        (Story) => (
            <div style={{ width: 320, height: 180 }}>
                <Story />
            </div>
        ),
    ],
});
export const Default = meta.story();
