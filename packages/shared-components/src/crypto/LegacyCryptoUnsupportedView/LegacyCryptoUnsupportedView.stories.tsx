/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE in the repository root for full details.
 */

import preview from "../../../.storybook/preview";
import React, { type JSX } from "react";
import { fn } from "storybook/test";

import {
    LegacyCryptoUnsupportedView,
    type LegacyCryptoUnsupportedViewActions,
    type LegacyCryptoUnsupportedViewSnapshot,
} from "./LegacyCryptoUnsupportedView";
import { useMockedViewModel } from "../../core/viewmodel";
import { withViewDocs } from "../../../.storybook/withViewDocs";

type WrapperProps = LegacyCryptoUnsupportedViewSnapshot & LegacyCryptoUnsupportedViewActions;

const LegacyCryptoUnsupportedViewWrapperImpl = ({ onSignOutClick, ...snapshotProps }: WrapperProps): JSX.Element => {
    const vm = useMockedViewModel(snapshotProps, { onSignOutClick });
    return <LegacyCryptoUnsupportedView vm={vm} />;
};
const LegacyCryptoUnsupportedViewWrapper = withViewDocs(
    LegacyCryptoUnsupportedViewWrapperImpl,
    LegacyCryptoUnsupportedView,
);

const meta = preview.meta({
    title: "Crypto/LegacyCryptoUnsupportedView",
    component: LegacyCryptoUnsupportedViewWrapper,
    tags: ["autodocs"],
    args: {
        brand: "Element",
        version: "v1.12.30",
        onSignOutClick: fn(),
    },
    parameters: {
        layout: "fullscreen",
    },
    // The view fills its parent, so give it a full-height parent as it has in the app.
    decorators: [
        (Story) => (
            <div style={{ height: "100vh" }}>
                <Story />
            </div>
        ),
    ],
});
export const Default = meta.story();
