/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../.storybook/preview";
import React from "react";

import { RichList } from "./RichList";
import { RichItem } from "../RichItem";

const avatar = (
    <div
        style={{
            width: 32,
            height: 32,
            backgroundColor: "#ccc",
            borderRadius: "50%",
        }}
    />
);

const meta = preview.meta({
    title: "Core/RichList",
    component: RichList,
    tags: ["autodocs"],
    decorators: [
        (Story) => (
            <div style={{ height: "220px", overflow: "hidden" }}>
                <Story />
            </div>
        ),
    ],
    args: {
        title: "Rich List Title",
        children: (
            <>
                <RichItem avatar={avatar} title="First Item" description="description" />
                <RichItem selected={true} avatar={avatar} title="Second Item" description="description" />
                <RichItem avatar={avatar} title="Third Item" description="description" />
                <RichItem avatar={avatar} title="Fourth Item" description="description" />
                <RichItem avatar={avatar} title="Fifth Item" description="description" />
            </>
        ),
    },
});
export const Default = meta.story();
export const Empty = meta.story({
    args: {
        isEmpty: true,
        children: "No items available",
    },
});
