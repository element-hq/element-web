/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@test-utils";
import React, { type JSX } from "react";
import { describe, expect, it } from "vitest";

import { Default, WithIcon } from "./TimedToastView.stories";
import { TimedToastView, type TimedToastViewSnapshot } from "./TimedToastView";
import { MockViewModel } from "../../viewmodel/MockViewModel";

describe("TimedToastView", () => {
    it("renders the default state", () => {
        const { container } = render(<Default.Component />);
        expect(container).toMatchSnapshot();
    });

    it("renders with an icon", () => {
        const { container } = render(<WithIcon.Component />);
        expect(container).toMatchSnapshot();
    });

    it("shows the icon before the message", () => {
        const Icon = (): JSX.Element => <svg data-testid="icon" />;
        render(
            <TimedToastView
                vm={new MockViewModel<TimedToastViewSnapshot>({ message: "Hello", isActive: true })}
                Icon={Icon}
            />,
        );
        expect(screen.getByTestId("icon")).toBeInTheDocument();
    });

    it("shows the message while active", () => {
        render(<TimedToastView vm={new MockViewModel<TimedToastViewSnapshot>({ message: "Hello", isActive: true })} />);
        expect(screen.getByText("Hello")).toBeInTheDocument();
    });

    it("renders nothing while inactive", () => {
        const { container } = render(
            <TimedToastView vm={new MockViewModel<TimedToastViewSnapshot>({ message: "Hello", isActive: false })} />,
        );
        expect(container).toBeEmptyDOMElement();
    });
});
