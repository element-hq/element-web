/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render } from "@test-utils";
import { describe, it, expect } from "vitest";
import React from "react";

import { Default, HasLockSolidIcon, HasChildren, IsCryptoEventBubble } from "./EventTileBubble.stories.tsx";

describe("EventTileBubble", () => {
    it("renders the event tile bubble", () => {
        const { container } = render(<Default.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders the event tile bubble with icon", () => {
        const { container } = render(<HasLockSolidIcon.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders the event tile bubble with children", () => {
        const { container } = render(<HasChildren.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders the event tile bubble as crypto event bubble", () => {
        const { container } = render(<IsCryptoEventBubble.Component />);
        expect(container).toMatchSnapshot();
    });
});
