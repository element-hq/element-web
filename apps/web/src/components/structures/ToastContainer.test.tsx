/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { act, render, screen } from "test-utils-rtl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import ToastStore from "../../stores/ToastStore";
import ToastContainer from "./ToastContainer";

class TestToast extends React.Component {
    public render(): React.ReactNode {
        return "Toast content";
    }
}

describe("ToastContainer", () => {
    const toast = { key: "test", title: "Test toast", priority: 1, component: TestToast };

    beforeEach(() => {
        ToastStore.sharedInstance().reset();
    });

    afterEach(() => {
        ToastStore.sharedInstance().reset();
        document.getElementById("mx_Toast_Container")?.remove();
    });

    it("renders toasts in the existing toast container, outside of the app", () => {
        const toastContainer = document.createElement("div");
        toastContainer.id = "mx_Toast_Container";
        document.body.appendChild(toastContainer);

        const { container } = render(<ToastContainer />);
        act(() => ToastStore.sharedInstance().addOrReplaceToast(toast));

        const alert = screen.getByRole("alert");
        expect(alert).toHaveTextContent("Toast content");
        expect(toastContainer).toContainElement(alert);
        expect(container).toBeEmptyDOMElement();
    });

    it("creates the toast container if it is missing, and removes the toast when dismissed", () => {
        render(<ToastContainer />);
        act(() => ToastStore.sharedInstance().addOrReplaceToast(toast));
        expect(document.getElementById("mx_Toast_Container")).toContainElement(screen.getByRole("alert"));

        act(() => ToastStore.sharedInstance().dismissToast(toast.key));
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("hides toasts from assistive technologies when asked to", () => {
        const { rerender } = render(<ToastContainer hideToSRUsers={false} />);
        act(() => ToastStore.sharedInstance().addOrReplaceToast(toast));
        expect(screen.getByRole("alert")).toBeInTheDocument();

        rerender(<ToastContainer hideToSRUsers={true} />);
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        expect(screen.getByText("Toast content")).toBeInTheDocument();
    });
});
