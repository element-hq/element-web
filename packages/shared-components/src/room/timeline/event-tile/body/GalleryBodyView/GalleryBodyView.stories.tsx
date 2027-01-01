/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import preview from "../../../../../../.storybook/preview";
import React, { type JSX } from "react";
import { useMockedViewModel } from "../../../../../core/viewmodel";
import { withViewDocs } from "../../../../../../.storybook/withViewDocs";
import { fn } from "storybook/test";
import {
    GalleryBodyView,
    GalleryBodyViewLayout,
    type GalleryBodyViewActions,
    type GalleryBodyViewSnapshot,
} from "./GalleryBodyView";
import elementImage from "../../../../../../static/element.png";
import tallImage from "../../../../../../static/tallImage.png";
import wideImage from "../../../../../../static/wideImage.png";

const images = [wideImage, tallImage, elementImage];

type GalleryBodyViewProps = GalleryBodyViewSnapshot & Partial<GalleryBodyViewActions> & { caption?: string };

/** Stands in for the image bodies the app renders in each tile, filling the tile like they do. */
function renderImage(index: number): JSX.Element {
    return (
        <img
            src={images[index % images.length]}
            alt={`Item ${index + 1}`}
            style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }}
        />
    );
}

/** Stands in for the file bodies the app renders in each row. */
function renderFile(index: number): JSX.Element {
    return <div style={{ padding: "8px", border: "1px solid currentcolor" }}>{`file-${index + 1}.pdf`}</div>;
}

const GalleryBodyViewWrapperImpl = ({ caption, expand, collapse, ...snapshot }: GalleryBodyViewProps): JSX.Element => {
    const vm = useMockedViewModel(snapshot, { expand: expand ?? fn(), collapse: collapse ?? fn() });
    const renderItem = snapshot.layout === GalleryBodyViewLayout.GRID ? renderImage : renderFile;

    return (
        <GalleryBodyView vm={vm} renderItem={renderItem}>
            {caption && <span>{caption}</span>}
        </GalleryBodyView>
    );
};

const GalleryBodyViewWrapper = withViewDocs(GalleryBodyViewWrapperImpl, GalleryBodyView);

const meta = preview.meta({
    title: "Timeline/Timeline Body/GalleryBodyView",
    component: GalleryBodyViewWrapper,
    tags: ["autodocs"],
    argTypes: {
        layout: {
            options: [GalleryBodyViewLayout.GRID, GalleryBodyViewLayout.LIST],
            control: { type: "select" },
        },
        itemCount: { control: { type: "number", min: 0 } },
        expanded: { control: "boolean" },
        collapsible: { control: "boolean" },
    },
    args: {
        layout: GalleryBodyViewLayout.GRID,
        itemCount: 3,
        expanded: false,
        collapsible: true,
        caption: "Photos from the weekend",
    },
});

export const Default = meta.story();

export const OneItem = meta.story({ args: { itemCount: 1, caption: undefined } });

export const TwoItems = meta.story({ args: { itemCount: 2, caption: undefined } });

export const FourItems = meta.story({ args: { itemCount: 4, caption: undefined } });

export const FiveItems = meta.story({ args: { itemCount: 5, caption: undefined } });

export const MoreItemsThanTiles = meta.story({ args: { itemCount: 8 } });

export const Expanded = meta.story({ args: { itemCount: 10, expanded: true } });

export const List = meta.story({ args: { layout: GalleryBodyViewLayout.LIST, itemCount: 3 } });

export const ListWithMoreItems = meta.story({ args: { layout: GalleryBodyViewLayout.LIST, itemCount: 8 } });

export const ExpandedList = meta.story({ args: { layout: GalleryBodyViewLayout.LIST, itemCount: 8, expanded: true } });
