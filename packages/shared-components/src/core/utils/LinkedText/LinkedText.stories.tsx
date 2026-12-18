/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../.storybook/preview";
import React, { type ComponentProps } from "react";
import { fn } from "storybook/test";

import { LinkedText } from "./LinkedText";
import { LinkedTextContext } from "./LinkedTextContext";

const meta = preview
    .type<{
        args: ComponentProps<typeof LinkedText> & ComponentProps<typeof LinkedTextContext>["value"];
    }>()
    .meta({
        title: "Core/LinkedText",
        component: LinkedText,
        decorators: [
            (Story, { args }) => (
                <LinkedTextContext.Provider
                    value={{
                        userIdListener: args.userIdListener,
                        roomAliasListener: args.roomAliasListener,
                        urlTargetTransformer: args.urlTargetTransformer,
                        hrefTransformer: args.hrefTransformer,
                    }}
                >
                    <Story />
                </LinkedTextContext.Provider>
            ),
        ],
        args: {
            children: "I love working on https://matrix.org.",
        },
        tags: ["autodocs"],
    });
export const Default = meta.story();

export const WithUserId = meta.story({
    args: {
        children: "I love talking to @alice:example.org.",
        userIdListener: fn(),
    },
});

export const WithRoomAlias = meta.story({
    args: {
        children: "I love talking in #general:example.org.",
        roomAliasListener: fn(),
    },
});

export const WithCustomUrlTarget = meta.story({
    args: {
        urlTargetTransformer: () => "_fake_target",
    },
    tags: ["skip-test"],
});

export const WithCustomHref = meta.story({
    args: {
        hrefTransformer: () => {
            return "https://example.org";
        },
    },
    tags: ["skip-test"],
});
