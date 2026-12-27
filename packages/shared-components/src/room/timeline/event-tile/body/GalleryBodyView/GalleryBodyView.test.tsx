/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@test-utils";
import React from "react";
import { describe, expect, it, vi } from "vitest";

import { MockViewModel } from "../../../../../core/viewmodel";
import {
    GalleryBodyView,
    GalleryBodyViewLayout,
    type GalleryBodyViewModel,
    type GalleryBodyViewSnapshot,
} from "./GalleryBodyView";
import { Default, List, MoreItemsThanTiles } from "./GalleryBodyView.stories";

function mkViewModel(snapshot: GalleryBodyViewSnapshot): GalleryBodyViewModel {
    return new MockViewModel<GalleryBodyViewSnapshot>(snapshot) as GalleryBodyViewModel;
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

    it("counts the items that do not fit in the grid on its last tile", () => {
        render(<MoreItemsThanTiles.Component />);

        const tiles = screen.getAllByRole("listitem");
        expect(tiles).toHaveLength(5);
        expect(tiles[4]).toHaveTextContent("+3");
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
        render(
            <GalleryBodyView
                vm={mkViewModel({ layout: GalleryBodyViewLayout.GRID, itemCount })}
                renderItem={(index) => <span>{index}</span>}
            />,
        );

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

    it("renders every item of a list", () => {
        const renderItem = vi.fn((index: number) => <span>{`file ${index}`}</span>);
        render(
            <GalleryBodyView
                vm={mkViewModel({ layout: GalleryBodyViewLayout.LIST, itemCount: 7 })}
                renderItem={renderItem}
            />,
        );

        expect(screen.getAllByRole("listitem")).toHaveLength(7);
        expect(renderItem).toHaveBeenCalledTimes(7);
        expect(screen.queryByText(/^\+/)).not.toBeInTheDocument();
    });

    it("applies the class names, ID and ref", () => {
        const ref = React.createRef<HTMLDivElement>();
        const { container } = render(
            <GalleryBodyView
                vm={mkViewModel({ layout: GalleryBodyViewLayout.GRID, itemCount: 2 })}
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
