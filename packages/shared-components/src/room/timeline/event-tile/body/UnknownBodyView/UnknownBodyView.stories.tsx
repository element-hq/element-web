/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import { withViewDocs } from "../../../../../../.storybook/withViewDocs";
import { UnknownBodyView } from "./UnknownBodyView";

const UnknownBodyViewWrapper = withViewDocs(UnknownBodyView, UnknownBodyView);

const meta = preview.meta({
    title: "Timeline/Timeline Body/UnknownBodyView",
    component: UnknownBodyViewWrapper,
    tags: ["autodocs"],
    args: {
        text: "Unsupported message body",
        className: "",
    },
});

export const Default = meta.story();

export const Multiline = meta.story({
    args: {
        text: "Unsupported message body\nwith preserved line breaks",
    },
});
