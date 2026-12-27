/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { render, screen } from "@test-utils";
import { describe, it, expect } from "vitest";
import userEvent from "@testing-library/user-event";

import { SectionCreated, ChatMoved, UnreadActivity } from "./RoomListToast.stories";

describe("<RoomListToast />", () => {
    it("renders SectionCreated story", () => {
        const { container } = render(<SectionCreated.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders ChatMoved story", () => {
        const { container } = render(<ChatMoved.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders UnreadActivity story", () => {
        const { container } = render(<UnreadActivity.Component />);
        expect(container).toMatchSnapshot();
    });

    it("calls onClose when the close button is clicked", async () => {
        const user = userEvent.setup();
        render(<SectionCreated.Component />);
        const closeButton = screen.getByRole("button", { name: "Close" });
        await user.click(closeButton);
        expect(SectionCreated.composed.args.onClose).toHaveBeenCalled();
    });

    it("calls onClick when the unread-activity toast is clicked", async () => {
        const user = userEvent.setup();
        render(<UnreadActivity.Component />);
        await user.click(screen.getByRole("button", { name: "Unread messages" }));
        expect(UnreadActivity.composed.args.onClick).toHaveBeenCalled();
    });
});
