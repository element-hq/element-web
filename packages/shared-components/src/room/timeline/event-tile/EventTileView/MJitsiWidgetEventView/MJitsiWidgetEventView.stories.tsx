/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React, { type JSX } from "react";
import { useMockedViewModel } from "../../../../../core/viewmodel";
import { withViewDocs } from "../../../../../../.storybook/withViewDocs";
import { MJitsiWidgetEventView, type MJitsiWidgetEventViewSnapshot } from "./MJitsiWidgetEventView";

type MJitsiWidgetEventViewProps = MJitsiWidgetEventViewSnapshot & {
    className?: string;
};

const MJitsiWidgetEventViewWrapperImpl = ({
    className,
    ...snapshot
}: MJitsiWidgetEventViewProps): JSX.Element | null => {
    const vm = useMockedViewModel(snapshot, {});

    return <MJitsiWidgetEventView vm={vm} className={className} />;
};

const MJitsiWidgetEventViewWrapper = withViewDocs(MJitsiWidgetEventViewWrapperImpl, MJitsiWidgetEventView);

const meta = preview.meta({
    title: "Timeline/Timeline Event/MJitsiWidgetEventView",
    component: MJitsiWidgetEventViewWrapper,
    tags: ["autodocs"],
    args: {
        isVisible: true,
        title: "Video conference started by Alice",
        subtitle: "Join the conference at the top of this room",
        className: "",
    },
});

export const Started = meta.story();

export const Updated = meta.story({
    args: {
        title: "Video conference updated by Alice",
        subtitle: "Join the conference from the room information card on the right",
    },
});

export const Ended = meta.story({
    args: {
        title: "Video conference ended by Alice",
        subtitle: null,
    },
});

export const Hidden = meta.story({
    args: {
        isVisible: false,
        title: "",
        subtitle: null,
    },
});

export const WithTimestamp = meta.story({
    args: {
        timestamp: <span>14:56</span>,
    },
});
