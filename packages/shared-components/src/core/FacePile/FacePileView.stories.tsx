/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { fn } from "storybook/test";

import type { Meta, StoryObj } from "@storybook/react-vite";
import {
    type FacePileViewActions,
    type FacePileViewProps,
    type FacePileViewSnapshot,
    FacePileView,
} from "./FacePileView";
import { withViewDocs } from "../../../.storybook/withViewDocs";
import profileLink1 from "../../../static/profile-pics/profile1.png";
import profileLink2 from "../../../static/profile-pics/profile2.png";
import profileLink3 from "../../../static/profile-pics/profile3.png";
import { MockViewModel, useMockedViewModel } from "../viewmodel";
import { type MemberAvatarViewSnapshot } from "../MemberAvatar/MemberAvatarView";

type FacePileViewStoryProps = FacePileViewSnapshot & FacePileViewActions & Pick<FacePileViewProps, "variant">;

const FacePileViewWrapperImpl = ({
    onClick,
    onMemberClick,
    variant,
    ...snapshot
}: FacePileViewStoryProps): React.ReactNode => {
    const vm = useMockedViewModel(snapshot, { onClick, onMemberClick });
    return <FacePileView vm={vm} variant={variant} />;
};

const FacePileViewWrapper = withViewDocs(FacePileViewWrapperImpl, FacePileView);

type MockProp = { id: string; name: string; url?: string; size?: string };

export class MockMemberAvatarViewModel extends MockViewModel<MemberAvatarViewSnapshot> {
    public constructor({ id, name, url, size = "20px" }: MockProp) {
        super({
            id,
            name,
            size,
            title: id,
            url,
        });
    }
}

const mockMembers = (size?: string): MockMemberAvatarViewModel[] => [
    new MockMemberAvatarViewModel({ id: "@bob:m.org", name: "Bob", url: profileLink1, size }),
    new MockMemberAvatarViewModel({ id: "@riley:m.org", name: "Riley", url: profileLink2, size }),
    new MockMemberAvatarViewModel({ id: "@andi:m.org", name: "Andi", url: profileLink3, size }),
];

const meta = {
    title: "Core/FacePileView",
    component: FacePileViewWrapper,
    tags: ["autodocs"],
    argTypes: {
        variant: {
            options: ["default", "pill"],
            control: { type: "inline-radio" },
        },
    },
    args: {
        memberAvatarViewModels: mockMembers(),
        onClick: fn(),
        onMemberClick: fn(),
    },
} satisfies Meta<typeof FacePileViewWrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithOverflowAndSummary: Story = {
    args: {
        memberAvatarViewModels: mockMembers("28px"),
        overflow: true,
        summary: "12 people you know have joined",
    },
};

export const WithTooltip: Story = {
    args: {
        memberAvatarViewModels: mockMembers("28px"),
        tooltipLabel: "View all 12 members",
        tooltipCaption: "Including Bob, Riley and Andi",
        isClickable: true,
    },
};

export const MemberTooltips: Story = {
    args: {
        memberAvatarViewModels: mockMembers("24px"),
        overflow: true,
        showMemberTooltips: true,
        isMemberClickable: true,
    },
};

export const Pill: Story = {
    args: {
        variant: "pill",
        summary: "12",
        ariaLabel: "12 members",
        tooltipLabel: "People",
        isClickable: true,
    },
};

export const PillPressed: Story = {
    args: {
        ...Pill.args,
        isPressed: true,
    },
};
