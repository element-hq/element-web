/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@test-utils";
import React from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Default, LimitReached, Narrow, NothingSelected, OneSelected } from "./SelectionBarView.stories";
import { SelectionBarView, type SelectionBarViewActions, type SelectionBarViewSnapshot } from "./SelectionBarView";
import { MockViewModel } from "../../../core/viewmodel/MockViewModel";
import { type TimedToastViewSnapshot } from "../../../core/toast/TimedToastView";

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

        it("renders with the limit toast", () => {
            const { container } = render(<LimitReached.Component />);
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

        /** A selection bar view model with the given count, and a limit toast that is showing or not. */
        const createVm = (count: number, isLimitToastVisible = false): TestViewModel =>
            new TestViewModel({
                count,
                timedToastViewModel: new MockViewModel<TimedToastViewSnapshot>({
                    message: "Maximum messages selected",
                    isActive: isLimitToastVisible,
                }),
            });

        it("shows the number of selected messages", () => {
            render(<SelectionBarView vm={createVm(3)} />);
            expect(screen.getByText("selected").parentElement).toHaveTextContent("3 selected");
        });

        it("calls onCancelClick when Cancel is clicked", async () => {
            const user = userEvent.setup();
            render(<SelectionBarView vm={createVm(3)} />);

            await user.click(screen.getByRole("button", { name: "Cancel" }));
            expect(onCancelClick).toHaveBeenCalledTimes(1);
        });

        it("calls onForwardClick when Forward is clicked", async () => {
            const user = userEvent.setup();
            render(<SelectionBarView vm={createVm(3)} />);

            await user.click(screen.getByRole("button", { name: "Forward" }));
            expect(onForwardClick).toHaveBeenCalledTimes(1);
        });

        it("shows the limit toast only when asked to", () => {
            const { rerender } = render(<SelectionBarView vm={createVm(10)} />);
            expect(screen.queryByText("Maximum messages selected")).not.toBeInTheDocument();

            rerender(<SelectionBarView vm={createVm(10, true)} />);
            expect(screen.getByText("Maximum messages selected")).toBeInTheDocument();
        });

        it("disables Forward when nothing is selected", async () => {
            const user = userEvent.setup();
            render(<SelectionBarView vm={createVm(0)} />);

            const forward = screen.getByRole("button", { name: "Forward" });
            expect(forward).toBeDisabled();
            await user.click(forward);
            expect(onForwardClick).not.toHaveBeenCalled();
        });
    });
});
