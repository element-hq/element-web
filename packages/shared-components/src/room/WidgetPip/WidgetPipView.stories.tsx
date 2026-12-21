/*
Copyright (c) 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import preview from "../../../.storybook/preview";
import React, { type JSX } from "react";
import { fn } from "storybook/test";

import { useMockedViewModel } from "../../core/viewmodel";
import { WidgetPipView, type WidgetPipViewActions, type WidgetPipViewSnapshot } from "./WidgetPipView";
import { withViewDocs } from "../../../.storybook/withViewDocs";

type WidgetPipViewProps = WidgetPipViewSnapshot &
    WidgetPipViewActions &
    Pick<React.ComponentProps<typeof WidgetPipView>, "variant">;

// Helper components that are provided outside of this storybook
const RoomAvatarMock: React.FC<{ className?: string; size: string }> = ({ className, size }) => (
    <div
        className={className}
        style={{
            width: size,
            height: size,
            borderRadius: "50%",
            backgroundColor: "grey",
        }}
    />
);
const PersistentAppMock: React.FC = () => <div style={{ backgroundColor: "grey", flexGrow: 1 }} />;

const WidgetPipViewWrapperImpl = ({
    onBackClick,
    persistentAppComponent,
    onStartMoving,
    variant,
    ...rest
}: WidgetPipViewProps): JSX.Element => {
    const vm = useMockedViewModel(rest, {
        onBackClick,
        persistentAppComponent,
        onStartMoving,
    });
    return <WidgetPipView vm={vm} RoomAvatar={RoomAvatarMock} variant={variant} />;
};

const WidgetPipViewWrapper = withViewDocs(WidgetPipViewWrapperImpl, WidgetPipView);

const meta = preview.meta({
    title: "Room/WidgetPipView",
    component: WidgetPipViewWrapper,
    tags: ["autodocs"],
    argTypes: {},
    args: {
        widgetId: "xyz",
        roomId: "roomId",
        roomName: "Room Name",
        onBackClick: fn(),
        persistentAppComponent: PersistentAppMock,
        onStartMoving: fn(),
    },
    parameters: {
        design: {
            type: "figma",
            url: "https://www.figma.com/design/aOEkaJtaBmPy058V7uoqVr/Element-Call-Updates---Q1-2026--New-?node-id=21-31333&p=f&t=zBuFi63PKdQ0Nhab-0",
        },
    },
});

/**
 * Rendered when using a widget with just a grey background.
 */
export const Default = meta.story({
    args: {},
});

/**
 * Rendered with a long name that should be ellipsised.
 */
export const WithLongName = meta.story({
    args: { roomName: "Looooooooooooooooooooooooooooooong room name" },
});

/**
 * Rendered when using a transparent background widget like Element Call.
 */
export const WithElementCallWidgetMock = meta.story({
    args: {
        roomName: "Element Call Room",
        persistentAppComponent: () => (
            <div
                style={{
                    flexGrow: 1,
                    display: "flex",
                    flexDirection: "column",
                }}
            >
                <div
                    style={{
                        flexGrow: 4,
                        backgroundColor: "gray",
                        borderRadius: "24px",
                    }}
                />
                <div
                    style={{
                        display: "flex",
                        justifyContent: "space-between",
                        margin: "10px",
                    }}
                >
                    <CallPill />
                    <CallPill />
                    <CallPill />
                    <CallPill />
                </div>
            </div>
        ),
    },
});
const CallPill: React.FC = () => (
    <div
        style={{
            borderRadius: "50%",
            width: "50px",
            height: "50px",
            backgroundColor: "grey",
        }}
    />
);
