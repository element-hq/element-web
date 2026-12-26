/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React, { type JSX } from "react";
import { EncryptionEventView, EncryptionEventState, type EncryptionEventViewSnapshot } from "./EncryptionEventView";
import { useMockedViewModel } from "../../../../../core/viewmodel/useMockedViewModel";
import { withViewDocs } from "../../../../../../.storybook/withViewDocs";

type EncryptionEventProps = EncryptionEventViewSnapshot;

const EncryptionEventViewWrapperImpl = ({
    className,
    ...rest
}: EncryptionEventProps & { className?: string }): JSX.Element => {
    const vm = useMockedViewModel(rest, {});

    return <EncryptionEventView vm={vm} className={className} />;
};
const EncryptionEventViewWrapper = withViewDocs(EncryptionEventViewWrapperImpl, EncryptionEventView);

const meta = preview.meta({
    title: "Timeline/Timeline Event/EncryptionEventView",
    component: EncryptionEventViewWrapper,
    tags: ["autodocs"],
    argTypes: {
        state: {
            options: Object.entries(EncryptionEventState)
                .filter(([key, value]) => key === value)
                .map(([key]) => key),
            control: { type: "select" },
        },
    },
    args: {
        state: EncryptionEventState.ENABLED,
        userName: "Alice",
        className: "",
    },
});

export const Default = meta.story();

export const ParametersChanged = meta.story({
    args: {
        state: EncryptionEventState.CHANGED,
    },
});

export const DisableAttempt = meta.story({
    args: {
        state: EncryptionEventState.DISABLE_ATTEMPT,
    },
});

export const EnabledDirectMessage = meta.story({
    args: {
        state: EncryptionEventState.ENABLED_DM,
        userName: "Alice",
    },
});

export const EnabledLocalRoom = meta.story({
    args: {
        state: EncryptionEventState.ENABLED_LOCAL,
    },
});

export const Unsupported = meta.story({
    args: {
        state: EncryptionEventState.UNSUPPORTED,
    },
});

export const WithTimestamp = meta.story({
    args: {
        state: EncryptionEventState.ENABLED,
        timestamp: <span>14:56</span>,
    },
});
