/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import preview from "../../../../../../.storybook/preview";
import React from "react";

import { TextualEventView as TextualEventComponent } from "./TextualEventView";
import { MockViewModel } from "../../../../../core/viewmodel/MockViewModel";

const meta = preview.meta({
    title: "Timeline/Timeline Event/TextualEventView",
    component: TextualEventComponent,
    tags: ["autodocs"],
    args: {
        vm: new MockViewModel({ content: "Dummy textual event text" }),
    },
});

export const Default = meta.story();

export const WithLink = meta.story({
    args: {
        vm: new MockViewModel({
            content: (
                <>
                    <span>Dummy [🤒] textual event text </span>
                    <a href="~">with link</a>
                </>
            ),
        }),
    },
});
