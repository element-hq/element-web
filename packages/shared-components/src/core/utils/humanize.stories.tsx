/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../.storybook/preview";
import React from "react";
import { Markdown } from "@storybook/addon-docs/blocks";
import humanizeTimeDoc from "../../../typedoc/functions/humanizeTime.md?raw";

const meta = preview.meta({
    title: "Core/Humanize",
    parameters: {
        docs: {
            page: () => (
                <>
                    <h1>humanize</h1>
                    <Markdown>{humanizeTimeDoc}</Markdown>
                </>
            ),
        },
    },
    tags: ["autodocs", "skip-test"],
});

// Docs-only story - renders nothing but triggers autodocs
export const Docs = meta.story({
    render: () => <></>,
});
