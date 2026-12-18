/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render, screen } from "@test-utils";
import { describe, it, expect, vi } from "vitest";
import React, { type JSX, useMemo, useState } from "react";
import userEvent from "@testing-library/user-event";

import {
    Default,
    MultipleLinks,
    LoadingAndFailed,
    WithRemoveButtons,
    Collapsed,
    ManyLinks,
} from "./MessageComposerUrlPreview.stories.tsx";
import {
    MessageComposerUrlPreviewView,
    type MessageComposerUrlPreviewSnapshot,
    type MessageComposerUrlPreviewSnapshotEntry,
} from "./MessageComposerUrlPreview";
import { MockViewModel } from "../../../core/viewmodel";

function snapshotOf(entries: MessageComposerUrlPreviewSnapshotEntry[]): MessageComposerUrlPreviewSnapshot {
    return {
        content: entries.map((entry) => entry.matched_url).join(" "),
        contentLinks: new Set(entries.map((entry) => entry.matched_url)),
        entries,
        isModified: false,
    };
}

/** Renders the view with entries that are really removed when their remove button is used. */
function RemovableHarness({
    initialEntries,
    onAllRemoved,
}: {
    initialEntries: MessageComposerUrlPreviewSnapshotEntry[];
    onAllRemoved: () => void;
}): JSX.Element {
    const [entries, setEntries] = useState(initialEntries);
    const vm = useMemo(() => new MockViewModel(snapshotOf(entries)), [entries]);
    return (
        <MessageComposerUrlPreviewView
            vm={vm}
            removePreview={(url) => setEntries((current) => current.filter((entry) => entry.matched_url !== url))}
            onAllRemoved={onAllRemoved}
        />
    );
}

const threeLinks: MessageComposerUrlPreviewSnapshotEntry[] = [
    "https://one.org",
    "https://two.org",
    "https://three.org",
].map((url) => ({ status: "failed", matched_url: url, include: true }));

function renderView(
    entries: MessageComposerUrlPreviewSnapshotEntry[],
    removePreview?: (url: string) => void,
): ReturnType<typeof render> {
    const snapshot: MessageComposerUrlPreviewSnapshot = {
        content: entries.map((entry) => entry.matched_url).join(" "),
        contentLinks: new Set(entries.map((entry) => entry.matched_url)),
        entries,
        isModified: false,
    };
    return render(<MessageComposerUrlPreviewView vm={new MockViewModel(snapshot)} removePreview={removePreview} />);
}

describe("MessageComposerUrlPreview", () => {
    it("renders a preview with an image", () => {
        const { container } = render(<Default.Component />);
        expect(screen.getByText("1 link")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "UK economy rebounds as Covid restrictions ease" })).toHaveAttribute(
            "href",
            "https://www.bbc.co.uk/news/business-56559073",
        );
        // The host drops the www. prefix
        expect(screen.getByText("bbc.co.uk")).toBeInTheDocument();
        expect(container).toMatchSnapshot();
    });

    it("renders a card per link, with the image, site logo or link icon", () => {
        const { container } = render(<MultipleLinks.Component />);
        expect(screen.getByText("4 links")).toBeInTheDocument();
        expect(screen.getAllByRole("listitem")).toHaveLength(4);
        expect(container).toMatchSnapshot();
    });

    it("renders loading and failed entries", () => {
        const { container } = render(<LoadingAndFailed.Component />);
        expect(screen.getByText("Fetching preview…")).toBeInTheDocument();
        expect(screen.getByText("element.io")).toBeInTheDocument();
        // A failed preview links its host and says there is no preview below it
        expect(screen.getByRole("link", { name: "example.com" })).toHaveAttribute("href", "https://example.com");
        expect(screen.getByText("No preview available")).toBeInTheDocument();
        expect(container).toMatchSnapshot();
    });

    it("has no remove or clear all buttons without removePreview", () => {
        render(<MultipleLinks.Component />);
        expect(screen.queryByRole("button", { name: /^Remove preview/ })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Clear all" })).not.toBeInTheDocument();
    });

    it("removes every preview when clear all is clicked", async () => {
        const removePreview = vi.fn();
        render(<WithRemoveButtons.Component removePreview={removePreview} />);

        await userEvent.click(screen.getByRole("button", { name: "Clear all" }));

        expect(removePreview).toHaveBeenCalledTimes(3);
        expect(removePreview).toHaveBeenCalledWith("https://www.bbc.co.uk/news/business-56559073");
        expect(removePreview).toHaveBeenCalledWith("https://github.com/element-hq/element-web/issues/12490");
        expect(removePreview).toHaveBeenCalledWith("https://nextcloud.com/s/frog");
    });

    it("removes the preview of the link whose remove button is clicked", async () => {
        const removePreview = vi.fn();
        render(<WithRemoveButtons.Component removePreview={removePreview} />);

        const buttons = screen.getAllByRole("button", { name: /^Remove preview/ });
        expect(buttons).toHaveLength(3);
        await userEvent.click(buttons[1]);

        expect(removePreview).toHaveBeenCalledWith("https://github.com/element-hq/element-web/issues/12490");
    });

    it("names the link in each remove button's label", () => {
        render(<LoadingAndFailed.Component removePreview={vi.fn()} />);
        expect(
            screen.getByRole("button", { name: "Remove preview UK economy rebounds as Covid restrictions ease" }),
        ).toBeInTheDocument();
        // Loading and failed previews have no title, so their host is used
        expect(screen.getByRole("button", { name: "Remove preview element.io" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Remove preview example.com" })).toBeInTheDocument();
    });

    it("names the link by its URL when that is its only title", () => {
        renderView(
            [
                {
                    status: "loaded",
                    matched_url: "https://example.org/page",
                    include: true,
                    preview: {
                        title: "https://example.org/page",
                        link: "https://example.org/page",
                        siteName: "example.org",
                        showTooltipOnLink: false,
                    },
                },
            ],
            vi.fn(),
        );
        expect(screen.getByRole("button", { name: "Remove preview https://example.org/page" })).toBeInTheDocument();
    });

    it("hides entries that are not included", () => {
        renderView([
            { status: "loading", matched_url: "https://element.io", include: true },
            { status: "failed", matched_url: "https://example.com", include: false },
        ]);
        expect(screen.getByText("1 link")).toBeInTheDocument();
        expect(screen.queryByText("example.com")).not.toBeInTheDocument();
    });

    it("renders nothing when every entry is removed", () => {
        const { container } = renderView([{ status: "failed", matched_url: "https://example.com", include: false }]);
        expect(container).toBeEmptyDOMElement();
    });

    describe("collapsing", () => {
        it("has no collapse button without toggleCollapsed", () => {
            render(<MultipleLinks.Component />);
            expect(screen.queryByRole("button", { name: /URL previews/ })).not.toBeInTheDocument();
        });

        it("shows the cards with a collapse button when expanded", () => {
            render(<WithRemoveButtons.Component />);
            const button = screen.getByRole("button", { name: "Collapse URL previews" });
            expect(button).toHaveAttribute("aria-expanded", "true");
            expect(screen.getByRole("list")).toBeVisible();
        });

        it("hides the cards but keeps the heading when collapsed", async () => {
            const toggleCollapsed = vi.fn();
            const { container } = render(<Collapsed.Component toggleCollapsed={toggleCollapsed} />);

            expect(screen.getByText("3 links")).toBeVisible();
            expect(screen.queryByRole("list")).not.toBeInTheDocument();
            expect(container).toMatchSnapshot();

            const button = screen.getByRole("button", { name: "Expand URL previews" });
            expect(button).toHaveAttribute("aria-expanded", "false");
            await userEvent.click(button);

            expect(toggleCollapsed).toHaveBeenCalledTimes(1);
            expect(screen.getByRole("list")).toBeVisible();
        });
    });

    describe("limiting the cards", () => {
        it("shows only the first three cards with a button for the rest", () => {
            render(<ManyLinks.Component />);
            expect(screen.getByText("5 links")).toBeInTheDocument();
            expect(screen.getAllByRole("listitem")).toHaveLength(3);
            expect(screen.getByRole("button", { name: "Show 2 other previews" })).toBeInTheDocument();
        });

        it("shows every card after the button is clicked, and can limit them again", async () => {
            const togglePreviewLimit = vi.fn();
            render(<ManyLinks.Component togglePreviewLimit={togglePreviewLimit} />);

            await userEvent.click(screen.getByRole("button", { name: "Show 2 other previews" }));
            expect(togglePreviewLimit).toHaveBeenCalledTimes(1);
            expect(screen.getAllByRole("listitem")).toHaveLength(5);

            await userEvent.click(screen.getByRole("button", { name: "Show fewer previews" }));
            expect(screen.getAllByRole("listitem")).toHaveLength(3);
        });

        it("shows every card without togglePreviewLimit, so none are unreachable", () => {
            render(<ManyLinks.Component togglePreviewLimit={undefined} />);
            expect(screen.getAllByRole("listitem")).toHaveLength(5);
            expect(screen.queryByRole("button", { name: /other previews/ })).not.toBeInTheDocument();
        });

        it("hides the button while collapsed", () => {
            render(<ManyLinks.Component collapsed={true} />);
            expect(screen.queryByRole("button", { name: "Show 2 other previews" })).not.toBeInTheDocument();
        });
    });

    describe("focus after removing a preview with the keyboard", () => {
        it("moves focus to the remove button of the card that takes its place", async () => {
            const onAllRemoved = vi.fn();
            render(<RemovableHarness initialEntries={threeLinks} onAllRemoved={onAllRemoved} />);

            screen.getAllByRole("button", { name: /^Remove preview/ })[1].focus();
            await userEvent.keyboard("{Enter}");

            expect(screen.queryByText("two.org")).not.toBeInTheDocument();
            const buttons = screen.getAllByRole("button", { name: /^Remove preview/ });
            expect(buttons).toHaveLength(2);
            // three.org is now the second card
            expect(buttons[1]).toHaveFocus();
            expect(onAllRemoved).not.toHaveBeenCalled();
        });

        it("moves focus to the previous card when the last card is removed", async () => {
            render(<RemovableHarness initialEntries={threeLinks} onAllRemoved={vi.fn()} />);

            screen.getAllByRole("button", { name: /^Remove preview/ })[2].focus();
            await userEvent.keyboard("{Enter}");

            expect(screen.getAllByRole("button", { name: /^Remove preview/ })[1]).toHaveFocus();
        });

        it("calls onAllRemoved when the only card is removed", async () => {
            const onAllRemoved = vi.fn();
            render(<RemovableHarness initialEntries={threeLinks.slice(0, 1)} onAllRemoved={onAllRemoved} />);

            screen.getByRole("button", { name: /^Remove preview/ }).focus();
            await userEvent.keyboard("{Enter}");

            expect(screen.queryByRole("list")).not.toBeInTheDocument();
            expect(onAllRemoved).toHaveBeenCalledTimes(1);
        });

        it("calls onAllRemoved when clear all is used", async () => {
            const onAllRemoved = vi.fn();
            render(<RemovableHarness initialEntries={threeLinks} onAllRemoved={onAllRemoved} />);

            screen.getByRole("button", { name: "Clear all" }).focus();
            await userEvent.keyboard("{Enter}");

            expect(screen.queryByRole("list")).not.toBeInTheDocument();
            expect(onAllRemoved).toHaveBeenCalledTimes(1);
        });

        it("leaves focus alone when a preview goes away while focus is elsewhere", () => {
            const onAllRemoved = vi.fn();
            const { rerender } = render(
                <>
                    <input aria-label="Composer" />
                    <MessageComposerUrlPreviewView
                        vm={new MockViewModel(snapshotOf(threeLinks.slice(0, 1)))}
                        removePreview={vi.fn()}
                        onAllRemoved={onAllRemoved}
                    />
                </>,
            );
            const composer = screen.getByRole("textbox", { name: "Composer" });
            composer.focus();

            // As when the link's text is deleted from the composer
            rerender(
                <>
                    <input aria-label="Composer" />
                    <MessageComposerUrlPreviewView
                        vm={new MockViewModel(snapshotOf([]))}
                        removePreview={vi.fn()}
                        onAllRemoved={onAllRemoved}
                    />
                </>,
            );

            expect(composer).toHaveFocus();
            expect(onAllRemoved).not.toHaveBeenCalled();
        });
    });
});
