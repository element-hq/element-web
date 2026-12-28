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
import { MKeyVerificationRequestView, type MKeyVerificationRequestViewSnapshot } from "./MKeyVerificationRequestView";

type MKeyVerificationRequestViewProps = MKeyVerificationRequestViewSnapshot & {
    className?: string;
};

const MKeyVerificationRequestViewWrapperImpl = ({
    className,
    ...snapshot
}: MKeyVerificationRequestViewProps): JSX.Element => {
    const vm = useMockedViewModel(snapshot, {});

    return <MKeyVerificationRequestView vm={vm} className={className} />;
};

const MKeyVerificationRequestViewWrapper = withViewDocs(
    MKeyVerificationRequestViewWrapperImpl,
    MKeyVerificationRequestView,
);

const meta = preview.meta({
    title: "Timeline/Timeline Event/MKeyVerificationRequestView",
    component: MKeyVerificationRequestViewWrapper,
    tags: ["autodocs"],
    args: {
        title: "Alice wants to verify",
        subtitle: "Alice (@alice:example.org)",
        className: "",
    },
});

export const Received = meta.story();

export const SentByMe = meta.story({
    args: {
        title: "You sent a verification request",
        subtitle: "Bob (@bob:example.org)",
    },
});

export const WithTimestamp = meta.story({
    args: {
        timestamp: <span>14:56</span>,
    },
});
