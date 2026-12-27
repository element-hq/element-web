/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import preview from "../../../../.storybook/preview";
import React, { type JSX } from "react";

import { TimedToastView, type TimedToastViewSnapshot } from "./TimedToastView";
import { useMockedViewModel } from "../../viewmodel";
import { withViewDocs } from "../../../../.storybook/withViewDocs";

const TimedToastViewWrapperImpl = (snapshot: TimedToastViewSnapshot): JSX.Element => {
    const vm = useMockedViewModel(snapshot, {});
    return <TimedToastView vm={vm} />;
};
const TimedToastViewWrapper = withViewDocs(TimedToastViewWrapperImpl, TimedToastView);

const meta = preview.meta({
    title: "Core/TimedToastView",
    component: TimedToastViewWrapper,
    tags: ["autodocs"],
    args: {
        message: "Maximum messages selected",
        isActive: true,
    },
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/yOgsviyHVkMjA3lEZZlTwh/Multi-select-and-Forward?node-id=353-15401",
        },
    },
});

export const Default = meta.story();
