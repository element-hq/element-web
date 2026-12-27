/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React, { type JSX, type ReactNode } from "react";
import { fn } from "storybook/test";
import { ReactionsRowButtonView } from "../ReactionsRowButton";
import { useMockedViewModel } from "../../../../../core/viewmodel";
import { withViewDocs } from "../../../../../../.storybook/withViewDocs";
import { ReactionsRowView, type ReactionsRowViewActions, type ReactionsRowViewSnapshot } from "./ReactionsRowView";

interface MockReactionButtonProps {
    content: string;
    count: number;
    isSelected?: boolean;
}

const MockReactionButton = ({ content, count, isSelected }: Readonly<MockReactionButtonProps>): JSX.Element => {
    const tooltipVm = useMockedViewModel(
        {
            formattedSenders: "Alice and Bob",
            caption: undefined,
            tooltipOpen: false,
        },
        {},
    );

    const vm = useMockedViewModel(
        {
            content,
            count,
            "isSelected": !!isSelected,
            "isDisabled": false,
            tooltipVm,
            "aria-label": `${count} reactions for ${content}`,
        },
        {
            onClick: fn(),
            setHoveredOrFocused: fn(),
        },
    );

    return <ReactionsRowButtonView vm={vm} />;
};

const DefaultReactionButtons = (): JSX.Element => (
    <>
        <MockReactionButton content="👍" count={4} isSelected />
        <MockReactionButton content="🎉" count={2} />
        <MockReactionButton content="👀" count={1} />
    </>
);

type WrapperProps = ReactionsRowViewSnapshot & Partial<ReactionsRowViewActions>;

const ReactionsRowViewWrapperImpl = ({
    onShowAllClick,
    onAddReactionClick,
    onAddReactionContextMenu,
    children,
    className,
    ...snapshotProps
}: WrapperProps & {
    children?: ReactNode;
    className?: string;
}): JSX.Element => {
    const vm = useMockedViewModel(snapshotProps, {
        onShowAllClick: onShowAllClick ?? fn(),
        onAddReactionClick: onAddReactionClick ?? fn(),
        onAddReactionContextMenu: onAddReactionContextMenu ?? fn(),
    });

    return (
        <ReactionsRowView vm={vm} className={className}>
            {children}
        </ReactionsRowView>
    );
};

const ReactionsRowViewWrapper = withViewDocs(ReactionsRowViewWrapperImpl, ReactionsRowView);

const meta = preview.meta({
    title: "Timeline/Timeline Reaction/ReactionsRow",
    component: ReactionsRowViewWrapper,
    tags: ["autodocs"],
    args: {
        ariaLabel: "Reactions",
        isVisible: true,
        children: <DefaultReactionButtons />,
        showAllButtonVisible: false,
        showAllButtonLabel: "Show all",
        showAddReactionButton: true,
        addReactionButtonLabel: "Add reaction",
        addReactionButtonVisible: true,
        addReactionButtonActive: false,
        addReactionButtonDisabled: false,
    },
});

export const Default = meta.story();

export const WithShowAllButton = meta.story({
    args: {
        showAllButtonVisible: true,
    },
});

export const AddReactionButtonActive = meta.story({
    args: {
        addReactionButtonActive: true,
    },
});

export const AddReactionButtonHiddenUntilHover = meta.story({
    args: {
        addReactionButtonVisible: false,
    },
});

export const Hidden = meta.story({
    args: {
        isVisible: false,
    },
});
