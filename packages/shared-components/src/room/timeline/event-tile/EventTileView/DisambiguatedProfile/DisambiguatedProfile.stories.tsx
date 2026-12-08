/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React, { type JSX, type ReactNode } from "react";
import { fn } from "storybook/test";
import {
    DisambiguatedProfileView,
    type DisambiguatedProfileViewSnapshot,
    type DisambiguatedProfileViewActions,
} from "./DisambiguatedProfileView";
import { useMockedViewModel } from "../../../../../core/viewmodel";
import { withViewDocs } from "../../../../../../.storybook/withViewDocs";

type DisambiguatedProfileProps = DisambiguatedProfileViewSnapshot & DisambiguatedProfileViewActions;

const DisambiguatedProfileViewWrapperImpl = ({
    onClick,
    className,
    children,
    ...rest
}: DisambiguatedProfileProps & {
    className?: string;
    children?: ReactNode;
}): JSX.Element => {
    const vm = useMockedViewModel(rest, { onClick });
    return (
        <DisambiguatedProfileView vm={vm} className={className}>
            {children}
        </DisambiguatedProfileView>
    );
};
const DisambiguatedProfileViewWrapper = withViewDocs(DisambiguatedProfileViewWrapperImpl, DisambiguatedProfileView);

const meta = preview.meta({
    title: "Timeline/Timeline Event/DisambiguatedProfile",
    component: DisambiguatedProfileViewWrapper,
    tags: ["autodocs"],
    argTypes: {
        displayName: { control: "text" },
        colorClass: { control: "text" },
        className: { control: "text" },
        displayIdentifier: { control: "text" },
        title: { control: "text" },
        emphasizeDisplayName: { control: "boolean" },
        userStatus: {
            status: { control: "string" },
            emoji: { control: "string" },
        },
    },
    args: {
        displayName: "Alice",
        emphasizeDisplayName: true,
        onClick: fn(),
    },
});

export const Default = meta.story();

export const WithMxid = meta.story({
    args: {
        displayName: "Alice",
        displayIdentifier: "@alice:example.org",
        colorClass: "mx_Username_color1",
    },
});

export const WithColorClass = meta.story({
    args: {
        displayName: "Bob",
        colorClass: "mx_Username_color3",
    },
});

export const Emphasized = meta.story({
    args: {
        displayName: "Charlie",
        emphasizeDisplayName: true,
    },
});

export const WithTooltip = meta.story({
    args: {
        displayName: "Diana",
        title: "Diana (@diana:example.org)",
    },
});

export const WithUserStatus = meta.story({
    args: {
        displayName: "Eve",
        title: "Eve (@eve:matrix.org)",
        userStatus: {
            emoji: "🏝️",
            text: "On holiday",
        },
    },
});

export const WithDecoration = meta.story({
    args: {
        children: <span style={{ color: "var(--cpd-color-text-badge-info)" }}>Guest</span>,
    },
});

export const FullExample = meta.story({
    args: {
        displayName: "Eve",
        displayIdentifier: "@eve:matrix.org",
        colorClass: "mx_Username_color5",
        title: "Eve (@eve:matrix.org)",
        emphasizeDisplayName: true,
        userStatus: {
            emoji: "🏝️",
            text: "On holiday",
        },
    },
});
