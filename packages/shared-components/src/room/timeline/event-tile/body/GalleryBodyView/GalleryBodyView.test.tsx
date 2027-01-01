/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { act, render, screen } from "@test-utils";
import userEvent from "@testing-library/user-event";
import React from "react";
import { describe, expect, it, vi } from "vitest";

import { BaseViewModel, MockViewModel } from "../../../../../core/viewmodel";
import {
    GalleryBodyView,
    GalleryBodyViewLayout,
    type GalleryBodyViewActions,
    type GalleryBodyViewSnapshot,
} from "./GalleryBodyView";
import {
    Default,
    Expanded,
    ExpandedList,
    List,
    ListWithMoreItems,
    MoreItemsThanTiles,
} from "./GalleryBodyView.stories";

class TestViewModel extends MockViewModel<GalleryBodyViewSnapshot> implements GalleryBodyViewActions {
    public expand = vi.fn();
    public collapse = vi.fn();
}

/** A view model whose actions change what it shows, to follow focus as the view updates. */
class StatefulViewModel extends BaseViewModel<GalleryBodyViewSnapshot, object> implements GalleryBodyViewActions {
    public constructor(snapshot: GalleryBodyViewSnapshot) {
        super({}, snapshot);
    }

    public expand = (): void => this.snapshot.merge({ expanded: true });
    public collapse = (): void => this.snapshot.merge({ expanded: false });
}

function mkViewModel(snapshot: Partial<GalleryBodyViewSnapshot> & { itemCount: number }): TestViewModel {
    return new TestViewModel({ layout: GalleryBodyViewLayout.GRID, expanded: false, collapsible: true, ...snapshot });
}

describe("GalleryBodyView", () => {
    it("renders a grid with its caption", () => {
        const { container } = render(<Default.Component />);

        expect(container).toMatchSnapshot();
        expect(screen.getAllByRole("listitem")).toHaveLength(3);
        expect(screen.getByText("Photos from the weekend")).toBeInTheDocument();
    });

    it("renders a list", () => {
        const { container } = render(<List.Component />);

        expect(container).toMatchSnapshot();
        expect(screen.getAllByRole("listitem")).toHaveLength(3);
    });

    it("renders an expanded grid and a list with more items", () => {
        const { container, unmount } = render(<Expanded.Component />);
        expect(container).toMatchSnapshot();
        expect(screen.getAllByRole("listitem")).toHaveLength(10);
        expect(screen.getByRole("button", { name: "Show less" })).toBeInTheDocument();
        unmount();

        render(<ListWithMoreItems.Component />);
        expect(screen.getAllByRole("listitem")).toHaveLength(5);
        expect(screen.getByRole("button", { name: "Show 3 more" })).toBeInTheDocument();
    });

    it("counts the items that do not fit in the grid on its last tile", () => {
        render(<MoreItemsThanTiles.Component />);

        const tiles = screen.getAllByRole("listitem");
        expect(tiles).toHaveLength(5);
        expect(screen.getByRole("button", { name: "Show 3 more" })).toHaveTextContent("+3");
        expect(screen.getByRole("img", { name: "Item 5" })).toBeInTheDocument();
        expect(screen.queryByRole("img", { name: "Item 6" })).not.toBeInTheDocument();
    });

    it.each([
        [1, ["", ""]],
        [2, ["", ""]],
        [3, ["", "half", "half"]],
        [4, ["half", "half", "half", "half"]],
        [5, ["half", "half", "third short", "third short", "third short"]],
    ])("lays out %i items", (itemCount, expected) => {
        render(<GalleryBodyView vm={mkViewModel({ itemCount })} renderItem={(index) => <span>{index}</span>} />);

        const tiles = screen.getAllByRole("listitem");
        expect(tiles).toHaveLength(itemCount);
        tiles.forEach((tile, index) => {
            const kinds = ["half", "third", "short"].filter((kind) =>
                [...tile.classList].some((name) => name.toLowerCase().includes(`tile${kind}`)),
            );
            expect(kinds.join(" ")).toBe(expected[index]);
            expect(tile).toHaveTextContent(String(index));
        });
    });

    it("shows the first five items of a list, and a button that shows the others", async () => {
        const vm = mkViewModel({ layout: GalleryBodyViewLayout.LIST, itemCount: 7 });
        const renderItem = vi.fn((index: number) => <span>{`file ${index}`}</span>);
        render(<GalleryBodyView vm={vm} renderItem={renderItem} />);

        expect(screen.getAllByRole("listitem")).toHaveLength(5);
        // Items that are not shown are not rendered, so their media is not fetched
        expect(renderItem).toHaveBeenCalledTimes(5);
        await userEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
        expect(vm.expand).toHaveBeenCalled();
    });

    it("shows a button on the last tile of the grid that shows the other items", async () => {
        const vm = mkViewModel({ itemCount: 9 });
        const renderItem = vi.fn((index: number) => <span>{`image ${index}`}</span>);
        render(<GalleryBodyView vm={vm} renderItem={renderItem} />);

        expect(renderItem).toHaveBeenCalledTimes(5);
        await userEvent.click(screen.getByRole("button", { name: "Show 4 more" }));
        expect(vm.expand).toHaveBeenCalled();
    });

    it.each([
        [6, "short"],
        [7, "half short"],
        [8, "third short"],
    ])("shows all %i items once expanded, the last one as %s", (itemCount, lastKind) => {
        const vm = mkViewModel({ itemCount, expanded: true });
        render(<GalleryBodyView vm={vm} renderItem={(index) => <span>{index}</span>} />);

        const tiles = screen.getAllByRole("listitem");
        expect(tiles).toHaveLength(itemCount);
        const kinds = ["half", "third", "short"].filter((kind) =>
            [...tiles[itemCount - 1].classList].some((name) => name.toLowerCase().includes(`tile${kind}`)),
        );
        expect(kinds.join(" ")).toBe(lastKind);
        expect(screen.getAllByRole("button")).toEqual([screen.getByRole("button", { name: "Show less" })]);
    });

    it("shows every item of an expanded list, and a button that shows only the first five again", async () => {
        const { container, unmount } = render(<ExpandedList.Component />);
        expect(container).toMatchSnapshot();
        expect(screen.getAllByRole("listitem")).toHaveLength(8);
        expect(screen.getAllByRole("button")).toEqual([screen.getByRole("button", { name: "Show less" })]);
        unmount();

        const vm = mkViewModel({ layout: GalleryBodyViewLayout.LIST, itemCount: 7, expanded: true });
        render(<GalleryBodyView vm={vm} renderItem={(index) => <span>{index}</span>} />);
        await userEvent.click(screen.getByRole("button", { name: "Show less" }));
        expect(vm.collapse).toHaveBeenCalled();
    });

    it.each([
        ["a gallery with no hidden items", { itemCount: 5, expanded: true }],
        ["a gallery that is not expanded", { itemCount: 8 }],
        ["a gallery that cannot be collapsed", { itemCount: 8, expanded: true, collapsible: false }],
    ])("has no button to collapse %s", (_, snapshot) => {
        render(<GalleryBodyView vm={mkViewModel(snapshot)} renderItem={(index) => <span>{index}</span>} />);

        expect(screen.queryByRole("button", { name: "Show less" })).not.toBeInTheDocument();
    });

    it.each([
        [GalleryBodyViewLayout.GRID, "+3"],
        [GalleryBodyViewLayout.LIST, "Show 3 more"],
    ])("moves focus to the button that expands the %s once collapsed", async (layout, expandText) => {
        const vm = new StatefulViewModel({ layout, itemCount: 8, expanded: false, collapsible: true });
        render(<GalleryBodyView vm={vm} renderItem={(index) => <span>{index}</span>} />);

        await userEvent.click(screen.getByRole("button", { name: "Show 3 more" }));
        expect(screen.getAllByRole("listitem")).toHaveLength(8);

        await userEvent.click(screen.getByRole("button", { name: "Show less" }));
        expect(screen.getAllByRole("listitem")).toHaveLength(5);
        expect(screen.queryByRole("button", { name: "Show less" })).not.toBeInTheDocument();
        const expandButton = screen.getByRole("button", { name: "Show 3 more" });
        expect(expandButton).toHaveTextContent(expandText);
        expect(expandButton).toHaveFocus();
    });

    it("leaves focus alone when the gallery is collapsed some other way", () => {
        const vm = new StatefulViewModel({
            layout: GalleryBodyViewLayout.LIST,
            itemCount: 8,
            expanded: true,
            collapsible: true,
        });
        render(<GalleryBodyView vm={vm} renderItem={(index) => <span>{index}</span>} />);

        act(() => vm.collapse());
        expect(screen.getByRole("button", { name: "Show 3 more" })).not.toHaveFocus();
    });

    it("applies the class names, ID and ref", () => {
        const ref = React.createRef<HTMLDivElement>();
        const { container } = render(
            <GalleryBodyView
                vm={mkViewModel({ itemCount: 2 })}
                renderItem={(index) => <span>{index}</span>}
                className="custom-root"
                tileClassName="custom-tile"
                id="gallery-id"
                ref={ref}
            />,
        );

        expect(container.firstChild).toHaveClass("custom-root");
        expect(container.firstChild).toHaveAttribute("id", "gallery-id");
        expect(ref.current).toBe(container.firstChild);
        screen.getAllByRole("listitem").forEach((tile) => expect(tile).toHaveClass("custom-tile"));
    });
});
