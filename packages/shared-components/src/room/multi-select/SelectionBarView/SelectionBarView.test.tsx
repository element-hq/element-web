/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@test-utils";
import React from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Default, Narrow, NothingSelected, OneSelected } from "./SelectionBarView.stories";
import { SelectionBarView, type SelectionBarViewActions, type SelectionBarViewSnapshot } from "./SelectionBarView";
import { MockViewModel } from "../../../core/viewmodel/MockViewModel";

describe("SelectionBarView", () => {
    afterEach(() => {
        vi.clearAllMocks();
    });

    describe("Storybook snapshots", () => {
        it("renders the default state", () => {
            const { container } = render(<Default.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders with one message selected", () => {
            const { container } = render(<OneSelected.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders with nothing selected", () => {
            const { container } = render(<NothingSelected.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders narrow", () => {
            const { container } = render(<Narrow.Component />);
            expect(container).toMatchSnapshot();
        });
    });

    describe("User interactions", () => {
        const onCancelClick = vi.fn();
        const onForwardClick = vi.fn();

        class TestViewModel extends MockViewModel<SelectionBarViewSnapshot> implements SelectionBarViewActions {
            public onCancelClick = onCancelClick;
            public onForwardClick = onForwardClick;
        }

        it("shows the number of selected messages", () => {
            render(<SelectionBarView vm={new TestViewModel({ count: 3 })} />);
            expect(screen.getByText("selected").parentElement).toHaveTextContent("3 selected");
        });

        it("calls onCancelClick when Cancel is clicked", async () => {
            const user = userEvent.setup();
            render(<SelectionBarView vm={new TestViewModel({ count: 3 })} />);

            await user.click(screen.getByRole("button", { name: "Cancel" }));
            expect(onCancelClick).toHaveBeenCalledTimes(1);
        });

        it("calls onForwardClick when Forward is clicked", async () => {
            const user = userEvent.setup();
            render(<SelectionBarView vm={new TestViewModel({ count: 3 })} />);

            await user.click(screen.getByRole("button", { name: "Forward" }));
            expect(onForwardClick).toHaveBeenCalledTimes(1);
        });

        it("disables Forward when nothing is selected", async () => {
            const user = userEvent.setup();
            render(<SelectionBarView vm={new TestViewModel({ count: 0 })} />);

            const forward = screen.getByRole("button", { name: "Forward" });
            expect(forward).toBeDisabled();
            await user.click(forward);
            expect(onForwardClick).not.toHaveBeenCalled();
        });
    });
});
