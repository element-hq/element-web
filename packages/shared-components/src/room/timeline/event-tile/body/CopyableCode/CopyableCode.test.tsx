/*
Copyright 2026 Rick van Hattem

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React from "react";
import { composeStories } from "@storybook/react-vite";
import { act, fireEvent, render, screen, waitFor } from "@test-utils";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as stories from "./CopyableCode.stories";

const { Default, WithoutButton } = composeStories(stories);

describe("CopyableCode", () => {
    afterEach(() => {
        vi.useRealTimers();
        window.getSelection()?.removeAllRanges();
    });

    it("leaves the text of the message as it was", () => {
        const { container } = render(<Default />);
        expect(container).toHaveTextContent("Your verification code is 482 913, thanks");
        expect(container).toMatchSnapshot();
    });

    it("copies from a click on the text", async () => {
        const onCopy = vi.fn().mockResolvedValue(true);
        render(<Default onCopy={onCopy} />);
        fireEvent.click(screen.getByText("482 913"));
        expect(onCopy).toHaveBeenCalledExactlyOnceWith("482913");
        expect(await screen.findByRole("button", { name: "Copied!" })).toBeInTheDocument();
    });

    it("copies once from a click on the button", async () => {
        const onCopy = vi.fn().mockResolvedValue(true);
        render(<Default onCopy={onCopy} />);
        fireEvent.click(screen.getByRole("button", { name: "Copy 482 913" }));
        expect(onCopy).toHaveBeenCalledExactlyOnceWith("482913");
        expect(await screen.findByRole("button", { name: "Copied!" })).toBeInTheDocument();
    });

    it("can be used with the keyboard", async () => {
        const onCopy = vi.fn().mockResolvedValue(true);
        render(<Default onCopy={onCopy} />);
        await userEvent.tab();
        expect(screen.getByRole("button", { name: "Copy 482 913" })).toHaveFocus();
        await userEvent.keyboard("{Enter}");
        expect(onCopy).toHaveBeenCalledExactlyOnceWith("482913");
        expect(await screen.findByRole("button", { name: "Copied!" })).toHaveFocus();
    });

    it("does not copy when the text is being selected", () => {
        const onCopy = vi.fn().mockResolvedValue(true);
        render(<Default onCopy={onCopy} />);
        window.getSelection()!.selectAllChildren(screen.getByText("482 913"));
        fireEvent.click(screen.getByText("482 913"));
        expect(onCopy).not.toHaveBeenCalled();
    });

    it("says so when copying fails", async () => {
        render(<Default onCopy={vi.fn().mockResolvedValue(false)} />);
        fireEvent.click(screen.getByRole("button", { name: "Copy 482 913" }));
        expect(await screen.findByRole("button", { name: "Failed to copy" })).toBeInTheDocument();
    });

    it("goes back to the copy icon after a while", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        render(<Default />);
        fireEvent.click(screen.getByRole("button", { name: "Copy 482 913" }));
        await screen.findByRole("button", { name: "Copied!" });
        await act(() => vi.advanceTimersByTimeAsync(2500));
        expect(screen.getByRole("button", { name: "Copy 482 913" })).toBeInTheDocument();
    });

    it("shows the hint on hover and the result in the same place", async () => {
        render(<Default />);
        const text = screen.getByText("482 913");
        await userEvent.hover(text);
        expect(await screen.findByRole("tooltip")).toHaveTextContent("Click to copy");
        await userEvent.click(text);
        await waitFor(() => expect(screen.getByRole("tooltip")).toHaveTextContent("Copied!"));
    });

    it("still copies from a click without a button", async () => {
        const onCopy = vi.fn().mockResolvedValue(true);
        render(<WithoutButton onCopy={onCopy} />);
        expect(screen.queryByRole("button")).not.toBeInTheDocument();
        await userEvent.click(screen.getByText("482 913"));
        expect(onCopy).toHaveBeenCalledExactlyOnceWith("482913");
        await waitFor(() => expect(screen.getByRole("tooltip")).toHaveTextContent("Copied!"));
    });
});
