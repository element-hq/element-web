/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import classNames from "classnames";
import React, { type JSX, type ReactNode, type Ref, useEffect, useRef } from "react";

import { type ViewModel, useViewModel } from "../../../../../core/viewmodel";
import { useI18n } from "../../../../../core/i18n/i18nContext";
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

/** The most items shown until the gallery is expanded. */
const COLLAPSED_ITEM_COUNT = 5;

export interface GalleryBodyViewSnapshot {
    /**
     * How the items are arranged.
     */
    layout: GalleryBodyViewLayout;
    /**
     * Number of items in the gallery.
     */
    itemCount: number;
    /**
     * Whether every item is shown. Otherwise only the first five are, with a button to show the others.
     */
    expanded: boolean;
    /**
     * Whether an expanded gallery offers a button to show only the first five items again. Only used when the
     * gallery has more than five items.
     */
    collapsible: boolean;
}

export interface GalleryBodyViewActions {
    /**
     * Show every item of the gallery.
     */
    expand: () => void;
    /**
     * Show only the first five items again.
     */
    collapse: () => void;
}

export type GalleryBodyViewModel = ViewModel<GalleryBodyViewSnapshot, GalleryBodyViewActions>;

interface GalleryBodyViewProps {
    /**
     * The view model for the component.
     */
    vm: GalleryBodyViewModel;
    /**
     * Renders the item at the given position in the gallery. Only called for the items that are shown.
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

const FULL: GridTile = { columns: 6, short: false };
const HALF: GridTile = { columns: 3, short: false };
const THIRD: GridTile = { columns: 2, short: true };

/**
 * The tiles of the grid for a number of tiles, in order. This follows the gallery layout of the mobile apps:
 * one or two items each take a full-width row, three items put one on top of two, four items make two rows of
 * two, and five put two on top of three smaller ones. Any further tiles, once the gallery is expanded, follow in
 * rows of three, with a last row of one or two spread over its width.
 */
function getGridTiles(tileCount: number): GridTile[] {
    switch (tileCount) {
        case 0:
            return [];
        case 1:
            return [FULL];
        case 2:
            return [FULL, FULL];
        case 3:
            return [FULL, HALF, HALF];
        case 4:
            return [HALF, HALF, HALF, HALF];
    }

    const tiles = [HALF, HALF, THIRD, THIRD, THIRD];
    for (let remaining = tileCount - tiles.length; remaining > 0; remaining -= 3) {
        if (remaining >= 3) tiles.push(THIRD, THIRD, THIRD);
        else if (remaining === 2) tiles.push({ ...HALF, short: true }, { ...HALF, short: true });
        else tiles.push({ ...FULL, short: true });
    }
    return tiles;
}

/**
 * Renders the body of a gallery message: its items, followed by its caption.
 *
 * Images and videos are shown as a grid of cropped tiles, any other gallery as a list with one item per row.
 * At first only five items are shown: the last tile of the grid, or a button under the list, shows how many
 * more there are and shows them all when pressed. Once expanded, a button under the items can show only the first
 * five again. The items themselves come from `renderItem`.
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
    const { translate: _t } = useI18n();
    const { layout, itemCount, expanded, collapsible } = useViewModel(vm);

    const shownCount = expanded ? itemCount : Math.min(itemCount, COLLAPSED_ITEM_COUNT);
    const hiddenCount = itemCount - shownCount;
    const showMoreLabel = _t("timeline|gallery|show_more", { count: hiddenCount });
    const canCollapse = expanded && collapsible && itemCount > COLLAPSED_ITEM_COUNT;

    // The button that collapsed the gallery goes away with the items it hid, so move focus to the button that
    // expands it again. Focusing it also scrolls it into view, should the gallery have shrunk out of view.
    const expandButtonRef = useRef<HTMLButtonElement>(null);
    const focusExpandButton = useRef(false);
    useEffect(() => {
        if (expanded || !focusExpandButton.current) return;
        focusExpandButton.current = false;
        expandButtonRef.current?.focus();
    }, [expanded]);

    const onCollapseClick = (): void => {
        focusExpandButton.current = true;
        vm.collapse();
    };

    let items: JSX.Element;
    if (layout === GalleryBodyViewLayout.GRID) {
        const tiles = getGridTiles(shownCount);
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
                            <button
                                ref={expandButtonRef}
                                type="button"
                                className={styles.hiddenCount}
                                aria-label={showMoreLabel}
                                onClick={vm.expand}
                            >
                                +{hiddenCount}
                            </button>
                        )}
                    </li>
                ))}
            </ul>
        );
    } else {
        items = (
            <>
                <ul className={styles.list}>
                    {Array.from({ length: shownCount }, (_, index) => (
                        <li key={index} className={styles.row}>
                            {renderItem(index)}
                        </li>
                    ))}
                </ul>
                {hiddenCount > 0 && (
                    <button ref={expandButtonRef} type="button" className={styles.showMore} onClick={vm.expand}>
                        {showMoreLabel}
                    </button>
                )}
            </>
        );
    }

    return (
        <div className={classNames(styles.root, className)} id={id} ref={ref}>
            {items}
            {canCollapse && (
                <button type="button" className={styles.showMore} onClick={onCollapseClick}>
                    {_t("timeline|gallery|show_less")}
                </button>
            )}
            {children}
        </div>
    );
}
