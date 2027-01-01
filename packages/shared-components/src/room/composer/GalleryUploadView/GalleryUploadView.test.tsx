/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@test-utils";
import React from "react";
import userEvent from "@testing-library/user-event";
import { describe, it, vi, afterEach, expect } from "vitest";

import {
    Default,
    OneItem,
    SeveralGalleries,
    WithCaption,
    WithMetadataChoice,
    WithOtherFiles,
} from "./GalleryUploadView.stories";
import {
    GalleryUploadView,
    type GalleryUploadViewActions,
    type GalleryUploadViewModel,
    type GalleryUploadViewSnapshot,
} from "./GalleryUploadView";
import { MockViewModel } from "../../../core/viewmodel/MockViewModel";

describe("GalleryUploadView", () => {
    afterEach(() => {
        vi.clearAllMocks();
    });

    describe("Storybook snapshots", () => {
        it("renders the default state", () => {
            const { container } = render(<Default.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders with a caption", () => {
            const { container } = render(<WithCaption.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders with other files", () => {
            const { container } = render(<WithOtherFiles.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders with the choice to remove metadata", () => {
            const { container } = render(<WithMetadataChoice.Component />);
            expect(container).toMatchSnapshot();
        });

        it("renders a single item", () => {
            const { container } = render(<OneItem.Component />);
            expect(container).toMatchSnapshot();
        });

        it("says that many items are sent as several galleries", () => {
            render(<SeveralGalleries.Component />);
            expect(screen.getAllByRole("listitem")).toHaveLength(70);
            expect(
                screen.getByText("These are sent as 2 galleries, as there are too many for one."),
            ).toBeInTheDocument();
        });
    });

    describe("User interactions", () => {
        const removeItem = vi.fn();
        const setCaption = vi.fn();
        const setStripMetadata = vi.fn();
        const send = vi.fn();
        const back = vi.fn();

        class TestViewModel extends MockViewModel<GalleryUploadViewSnapshot> implements GalleryUploadViewActions {
            public removeItem = removeItem;
            public setCaption = setCaption;
            public setStripMetadata = setStripMetadata;
            public send = send;
            public back = back;
        }

        const snapshot: GalleryUploadViewSnapshot = {
            items: [
                { id: "a", name: "first.png", kind: "image", url: "blob:first" },
                { id: "b", name: "second.mp4", kind: "video", url: "blob:second" },
            ],
            caption: "",
            otherFileCount: 0,
            galleryCount: 1,
        };

        it("previews each item", () => {
            render(<GalleryUploadView vm={new TestViewModel(snapshot)} />);

            const list = screen.getByRole("list", { name: "Gallery items" });
            expect(list.children).toHaveLength(2);
            expect(screen.getByRole("img", { name: "first.png" })).toHaveAttribute("src", "blob:first");
            expect(screen.getByLabelText("second.mp4").tagName).toBe("VIDEO");
            expect(screen.getByRole("button", { name: "Send gallery" })).toBeInTheDocument();
            expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
        });

        it("removes an item", async () => {
            const user = userEvent.setup();
            render(<GalleryUploadView vm={new TestViewModel(snapshot)} />);

            await user.click(screen.getByRole("button", { name: "Remove second.mp4" }));
            expect(removeItem).toHaveBeenCalledWith("b");
        });

        it("focuses the caption first, so that Enter sends rather than removes an item", () => {
            render(<GalleryUploadView vm={new TestViewModel(snapshot)} />);

            expect(screen.getByRole("textbox", { name: "Caption (optional)" })).toHaveFocus();
        });

        describe("after removing an item", () => {
            /** Removes items as the real view model does. */
            class RemovingViewModel implements GalleryUploadViewModel {
                private listeners = new Set<() => void>();
                public constructor(private snapshot: GalleryUploadViewSnapshot) {}
                public getSnapshot = (): GalleryUploadViewSnapshot => this.snapshot;
                public subscribe = (listener: () => void): (() => void) => {
                    this.listeners.add(listener);
                    return () => this.listeners.delete(listener);
                };
                public removeItem = (id: string): void => {
                    this.snapshot = { ...this.snapshot, items: this.snapshot.items.filter((item) => item.id !== id) };
                    this.listeners.forEach((listener) => listener());
                };
                public setCaption = setCaption;
                public setStripMetadata = setStripMetadata;
                public send = send;
                public back = back;
            }

            const threeItems: GalleryUploadViewSnapshot = {
                ...snapshot,
                items: [...snapshot.items, { id: "c", name: "third.png", kind: "image", url: "blob:third" }],
            };

            it("focuses the item after it", async () => {
                const user = userEvent.setup();
                render(<GalleryUploadView vm={new RemovingViewModel(threeItems)} />);

                await user.click(screen.getByRole("button", { name: "Remove first.png" }));
                expect(screen.getByRole("button", { name: "Remove second.mp4" })).toHaveFocus();
            });

            it("focuses the item before it if it was the last", async () => {
                const user = userEvent.setup();
                render(<GalleryUploadView vm={new RemovingViewModel(threeItems)} />);

                await user.click(screen.getByRole("button", { name: "Remove third.png" }));
                expect(screen.getByRole("button", { name: "Remove second.mp4" })).toHaveFocus();
            });

            it("focuses the caption once one item is left", async () => {
                const user = userEvent.setup();
                render(<GalleryUploadView vm={new RemovingViewModel(snapshot)} />);

                screen.getByRole("button", { name: "Remove first.png" }).focus();
                await user.keyboard("{Enter}");
                expect(screen.queryByRole("button", { name: /Remove/ })).not.toBeInTheDocument();
                expect(screen.getByRole("textbox", { name: "Caption (optional)" })).toHaveFocus();
            });
        });

        it("does not offer to remove the last item", () => {
            render(<GalleryUploadView vm={new TestViewModel({ ...snapshot, items: [snapshot.items[0]] })} />);

            expect(screen.queryByRole("button", { name: /Remove/ })).not.toBeInTheDocument();
            expect(screen.getByRole("button", { name: "Send" })).toBeInTheDocument();
        });

        it("edits the caption", async () => {
            const user = userEvent.setup();
            render(<GalleryUploadView vm={new TestViewModel(snapshot)} />);

            await user.type(screen.getByRole("textbox", { name: "Caption (optional)" }), "A");
            expect(setCaption).toHaveBeenCalledWith("A");
        });

        it("sends with the button or by pressing enter in the caption", async () => {
            const user = userEvent.setup();
            render(<GalleryUploadView vm={new TestViewModel(snapshot)} />);

            await user.click(screen.getByRole("button", { name: "Send gallery" }));
            expect(send).toHaveBeenCalledTimes(1);

            await user.type(screen.getByRole("textbox", { name: "Caption (optional)" }), "{Enter}");
            expect(send).toHaveBeenCalledTimes(2);
        });

        it("goes back", async () => {
            const user = userEvent.setup();
            render(<GalleryUploadView vm={new TestViewModel(snapshot)} />);

            await user.click(screen.getByRole("button", { name: "Back" }));
            expect(back).toHaveBeenCalled();
            expect(send).not.toHaveBeenCalled();
        });

        it("changes whether to remove metadata", async () => {
            const user = userEvent.setup();
            render(<GalleryUploadView vm={new TestViewModel({ ...snapshot, stripMetadata: true })} />);

            const checkbox = screen.getByRole("checkbox", { name: "Remove location and other metadata" });
            expect(checkbox).toBeChecked();
            await user.click(checkbox);
            expect(setStripMetadata).toHaveBeenCalledWith(false);
        });

        it("says how many other files are sent on their own", () => {
            render(<GalleryUploadView vm={new TestViewModel({ ...snapshot, otherFileCount: 1 })} />);

            expect(screen.getByText("1 other file will be sent as a message of its own.")).toBeInTheDocument();
        });
    });
});
