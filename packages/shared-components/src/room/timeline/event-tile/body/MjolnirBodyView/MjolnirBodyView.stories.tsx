/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React, { type JSX } from "react";
import { fn } from "storybook/test";
import { useMockedViewModel } from "../../../../../core/viewmodel";
import { withViewDocs } from "../../../../../../.storybook/withViewDocs";
import { MjolnirBodyView, type MjolnirBodyViewActions, type MjolnirBodyViewSnapshot } from "./MjolnirBodyView";

type MjolnirBodyViewProps = MjolnirBodyViewSnapshot &
    MjolnirBodyViewActions & {
        className?: string;
    };

const MjolnirBodyViewWrapperImpl = ({ onAllow, className, ...snapshot }: MjolnirBodyViewProps): JSX.Element => {
    const vm = useMockedViewModel(snapshot, { onAllow });

    return <MjolnirBodyView vm={vm} className={className} />;
};

const MjolnirBodyViewWrapper = withViewDocs(MjolnirBodyViewWrapperImpl, MjolnirBodyView);

const meta = preview.meta({
    title: "Timeline/Timeline Body/MjolnirBodyView",
    component: MjolnirBodyViewWrapper,
    tags: ["autodocs"],
    args: {
        onAllow: fn(),
        className: "",
    },
});

export const Default = meta.story();
