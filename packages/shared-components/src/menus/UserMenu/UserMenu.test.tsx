/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render } from "@test-utils";
import React from "react";
import { describe, it, expect } from "vitest";
import userEvent from "@testing-library/user-event";

import {
    Default,
    LongerName,
    Condensed,
    Guest,
    Open,
    NoAvatar,
    WithStatus,
    WithStatusOpen,
} from "./UserMenu.stories.tsx";

describe("UserMenu", () => {
    it("renders a button", async () => {
        const { container } = render(<Default.Component />);
        expect(container).toMatchSnapshot();
    });
    it("renders a button with a longer name", async () => {
        const { container } = render(<LongerName.Component />);
        expect(container).toMatchSnapshot();
    });
    it("renders condensed view", async () => {
        const { container } = render(<Condensed.Component />);
        expect(container).toMatchSnapshot();
    });
    it("renders the status emoji when set", async () => {
        const { container } = render(<WithStatus.Component />);
        expect(container).toMatchSnapshot();
    });
    it("renders a menu", async () => {
        const { baseElement, getByRole } = render(<Default.Component />);
        await userEvent.click(getByRole("button"));
        expect(baseElement).toMatchSnapshot();
    });
    it("renders a guest menu", async () => {
        const { baseElement, getByRole } = render(<Guest.Component />);
        await userEvent.click(getByRole("button"));
        expect(baseElement).toMatchSnapshot();
    });
    it("renders an open menu", async () => {
        const { baseElement } = render(<Open.Component />);
        expect(baseElement).toMatchSnapshot();
    });
    it("renders a menu without an avatar", async () => {
        const { baseElement } = render(<NoAvatar.Component />);
        expect(baseElement).toMatchSnapshot();
    });
    it("renders an open menu with user status", async () => {
        const { container } = render(<WithStatusOpen.Component />);
        expect(container).toMatchSnapshot();
    });
});
