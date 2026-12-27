/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import classNames from "classnames";
import React, { type JSX, type ReactNode, type Ref } from "react";

import { type ViewModel, useViewModel } from "../../../../../core/viewmodel";
import styles from "./GalleryBodyView.module.css";

/**
 * How the items of a gallery are arranged.
 */
export const enum GalleryBodyViewLayout {
    /** Tiles of equal height, for galleries of images and videos. */
    GRID = "GRID",
    /** One item per row, for galleries holding audio or other files. */
    LIST = "LIST",
}

/** The most tiles the grid shows. Any further items are counted on the last tile. */
const MAX_GALLERY_TILES = 5;

export interface GalleryBodyViewSnapshot {
    /**
     * How the items are arranged.
     */
    layout: GalleryBodyViewLayout;
    /**
     * Number of items in the gallery.
     */
    itemCount: number;
}

export type GalleryBodyViewModel = ViewModel<GalleryBodyViewSnapshot>;

interface GalleryBodyViewProps {
    /**
     * The view model for the component.
     */
    vm: GalleryBodyViewModel;
    /**
     * Renders the item at the given position in the gallery.
     */
    renderItem: (index: number) => ReactNode;
    /**
     * Optional caption, rendered under the items.
     */
    children?: ReactNode;
    /**
     * Optional CSS class names applied to the root element.
     */
    className?: string;
    /**
     * Optional CSS class names applied to each tile of the grid, so the host can make what it renders there
     * fill the tile.
     */
    tileClassName?: string;
    /**
     * Optional ID for the root element.
     */
    id?: string;
    /**
     * Optional ref forwarded to the root element.
     */
    ref?: Ref<HTMLDivElement>;
}

/** Where a tile sits in the grid: how many of the six columns it spans, and whether its row is a short one. */
interface GridTile {
    columns: 2 | 3 | 6;
    short: boolean;
}

/**
 * The tiles of the grid for a number of items, in order. This follows the gallery layout of the mobile apps:
 * one or two items each take a full-width row, three items put one on top of two, four items make two rows of
 * two, and five or more put two on top of three smaller ones.
 */
function getGridTiles(itemCount: number): GridTile[] {
    const full: GridTile = { columns: 6, short: false };
    const half: GridTile = { columns: 3, short: false };
    const third: GridTile = { columns: 2, short: true };

    switch (itemCount) {
        case 0:
            return [];
        case 1:
            return [full];
        case 2:
            return [full, full];
        case 3:
            return [full, half, half];
        case 4:
            return [half, half, half, half];
        default:
            return [half, half, third, third, third];
    }
}

/**
 * Renders the body of a gallery message: its items, followed by its caption.
 *
 * Images and videos are shown as a grid of cropped tiles of at most {@link MAX_GALLERY_TILES}, whose last
 * tile counts the items that do not fit. Any other gallery lists its items, one per row. The items
 * themselves come from `renderItem`.
 */
export function GalleryBodyView({
    vm,
    renderItem,
    children,
    className,
    tileClassName,
    id,
    ref,
}: Readonly<GalleryBodyViewProps>): JSX.Element {
    const { layout, itemCount } = useViewModel(vm);

    let items: JSX.Element;
    if (layout === GalleryBodyViewLayout.GRID) {
        const hiddenCount = Math.max(0, itemCount - MAX_GALLERY_TILES);
        const tiles = getGridTiles(itemCount);
        items = (
            <ul className={styles.grid}>
                {tiles.map((tile, index) => (
                    <li
                        // Gallery items have no ID of their own: their position is what identifies them
                        // oxlint-disable-next-line react/no-array-index-key
                        key={index}
                        className={classNames(styles.tile, tileClassName, {
                            [styles.tileThird]: tile.columns === 2,
                            [styles.tileHalf]: tile.columns === 3,
                            [styles.tileShort]: tile.short,
                        })}
                    >
                        {renderItem(index)}
                        {hiddenCount > 0 && index === tiles.length - 1 && (
                            <span className={styles.hiddenCount}>+{hiddenCount}</span>
                        )}
                    </li>
                ))}
            </ul>
        );
    } else {
        items = (
            <ul className={styles.list}>
                {Array.from({ length: itemCount }, (_, index) => (
                    <li key={index} className={styles.row}>
                        {renderItem(index)}
                    </li>
                ))}
            </ul>
        );
    }

    return (
        <div className={classNames(styles.root, className)} id={id} ref={ref}>
            {items}
            {children}
        </div>
    );
}
