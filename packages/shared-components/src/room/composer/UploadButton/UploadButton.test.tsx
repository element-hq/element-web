/*
 * Copyright (c) 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */
import React from "react";
import { render, screen } from "@test-utils";
import { describe, it, expect } from "vitest";
import { userEvent } from "vitest/browser";
import { fn } from "storybook/test";
// CSS is crucial for this component to work because compound uses CSS to hide a tooltip that
// otherwise blocks click to it.
import "@vector-im/compound-web/dist/style.css";

import { Default, WithOneOption } from "./UploadButton.stories.tsx";

describe("UploadButton", () => {
    it("renders a default button", () => {
        const { container } = render(<Default.Component />);
        expect(container).toMatchSnapshot();
    });
    it("will provide one option when only one is available", async () => {
        userEvent.setup();
        const onUploadOptionSelected = fn();
        const { getByRole } = render(<WithOneOption.Component onUploadOptionSelected={onUploadOptionSelected} />);
        await userEvent.click(getByRole("button", { name: "Attachment" }));
        expect(onUploadOptionSelected).toHaveBeenCalledWith("local");
    });
    it("can open the menu and select an option", async () => {
        const onUploadOptionSelected = fn();
        const { container, getByRole } = render(<Default.Component onUploadOptionSelected={onUploadOptionSelected} />);
        await userEvent.click(getByRole("button", { name: "Attachment" }));
        expect(container).toMatchSnapshot();
        await userEvent.click(screen.getByRole("menuitem", { name: "Fun Button" }));
        expect(onUploadOptionSelected).toHaveBeenCalledWith("fun");
    });
    it("can ctrl click to get the first option", async () => {
        userEvent.setup();
        const onUploadOptionSelected = fn();
        const { getByRole } = render(<Default.Component onUploadOptionSelected={onUploadOptionSelected} />);
        await userEvent.keyboard("[ControlLeft>]");
        await userEvent.click(getByRole("button", { name: "Attachment" }));
        expect(onUploadOptionSelected).toHaveBeenCalledWith("local");
    });
});
