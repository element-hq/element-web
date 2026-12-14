/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import preview from "../../../.storybook/preview";
import React from "react";
import { fn } from "storybook/test";
import { CheckIcon } from "@vector-im/compound-design-tokens/assets/web/icons";

import { GenericToast } from "./GenericToast";

const meta = preview.meta({
    title: "Core/GenericToast",
    component: GenericToast,
    tags: ["autodocs"],
    args: {
        description: "You have unverified sessions.",
        primaryLabel: "Accept",
        onPrimaryClick: fn(),
        secondaryLabel: "Reject",
        onSecondaryClick: fn(),
    },
});

export const Default = meta.story();

export const WithDetail = meta.story({
    args: {
        detail: "Some more detail about the toast.",
    },
});

export const PrimaryOnly = meta.story({
    args: {
        secondaryLabel: undefined,
        onSecondaryClick: undefined,
    },
});

export const Destructive = meta.story({
    args: {
        destructive: "secondary",
    },
});

export const WithIcons = meta.story({
    args: {
        PrimaryIcon: CheckIcon,
    },
});

export const WithLink = meta.story({
    args: {
        description: (
            <span>
                Soon, unverified devices will not be able to send and receive messages.{" "}
                <a href="https://example.org">Learn more</a>
            </span>
        ),
    },
});
