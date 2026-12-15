/*
 * Copyright (c) 2025 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../.storybook/preview";
import React from "react";
import { fn } from "storybook/test";
import { Button } from "@vector-im/compound-web";

import { Banner } from "./Banner";
import avatarImage from "../../../../static/element.png";

const meta = preview.meta({
    title: "Room/Banner",
    component: Banner,
    tags: ["autodocs"],
    args: {
        children: <p>Hello! This is a status banner.</p>,
        onClose: fn(),
    },
});

export const Default = meta.story();
export const Info = meta.story({
    args: {
        type: "info",
    },
});
export const Success = meta.story({
    args: {
        type: "success",
    },
});
export const Critical = meta.story({
    args: {
        type: "critical",
    },
});
export const WithAction = meta.story({
    args: {
        children: (
            <p>
                Alice's (<b>@alice:example.com</b>) identity was reset. <a href="https://example.org">Learn more</a>
            </p>
        ),
        actions: (
            <Button kind="primary" size="md">
                Withdraw verification
            </Button>
        ),
    },
});

export const WithAvatarImage = meta.story({
    args: {
        avatar: <img alt="Example" src={avatarImage} />,
    },
});

export const WithoutClose = meta.story({
    args: {
        onClose: undefined,
    },
});

export const WithLoadsOfContent = meta.story({
    args: {
        type: "info",
        children: (
            <p>
                Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed quis massa facilisis, venenatis risus
                consectetur, sagittis libero. Aenean et scelerisque justo. Nunc luctus, mi sed facilisis suscipit, magna
                ante pharetra sem, eu rutrum purus quam quis arcu. Sed eleifend arcu vitae magna sodales, sit amet
                fermentum urna dictum. Mauris vel velit pulvinar enim mollis tincidunt. Vivamus egestas rhoncus
                sagittis. Curabitur auctor vehicula massa, et cursus lacus laoreet a. Maecenas et sollicitudin lectus,
                in ligula.
            </p>
        ),
    },
});
