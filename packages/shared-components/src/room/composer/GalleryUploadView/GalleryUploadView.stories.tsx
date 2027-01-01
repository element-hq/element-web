/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import preview from "../../../../.storybook/preview";
import React, { type JSX } from "react";
import { fn } from "storybook/test";

import {
    GalleryUploadView,
    type GalleryUploadItem,
    type GalleryUploadViewActions,
    type GalleryUploadViewSnapshot,
} from "./GalleryUploadView";
import { useMockedViewModel } from "../../../core/viewmodel";
import { withViewDocs } from "../../../../.storybook/withViewDocs";
import elementImage from "../../../../static/element.png";
import tallImage from "../../../../static/tallImage.png";
import wideImage from "../../../../static/wideImage.png";

const images = [wideImage, tallImage, elementImage];

type GalleryUploadViewProps = Omit<GalleryUploadViewSnapshot, "items"> &
    GalleryUploadViewActions & {
        /** How many images to preview. */
        itemCount: number;
    };

function makeItems(count: number): GalleryUploadItem[] {
    return Array.from({ length: count }, (_, index) => ({
        id: `item-${index}`,
        name: `photo-${index + 1}.png`,
        kind: "image",
        url: images[index % images.length],
    }));
}

const GalleryUploadViewWrapperImpl = ({
    itemCount,
    removeItem,
    setCaption,
    setStripMetadata,
    send,
    back,
    ...snapshot
}: GalleryUploadViewProps): JSX.Element => {
    const vm = useMockedViewModel(
        { ...snapshot, items: makeItems(itemCount) },
        { removeItem, setCaption, setStripMetadata, send, back },
    );
    return <GalleryUploadView vm={vm} />;
};

const GalleryUploadViewWrapper = withViewDocs(GalleryUploadViewWrapperImpl, GalleryUploadView);

const meta = preview.meta({
    title: "Room/Composer/GalleryUploadView",
    component: GalleryUploadViewWrapper,
    tags: ["autodocs"],
    argTypes: {
        itemCount: { control: { type: "number", min: 1 } },
    },
    args: {
        itemCount: 4,
        caption: "",
        otherFileCount: 0,
        galleryCount: 1,
        removeItem: fn(),
        setCaption: fn(),
        setStripMetadata: fn(),
        send: fn(),
        back: fn(),
    },
    // The view sits inside a dialog in the app, so constrain it to the width of a dialog's content
    decorators: [
        (Story) => (
            <div style={{ width: "560px" }}>
                <Story />
            </div>
        ),
    ],
});

export const Default = meta.story();

/** With a caption typed. */
export const WithCaption = meta.story({ args: { caption: "Photos from the weekend" } });

/** Some of the attached files can't go in the gallery. */
export const WithOtherFiles = meta.story({ args: { itemCount: 3, otherFileCount: 2 } });

/** More items than one gallery holds, which scroll in the preview and are sent as several galleries. */
export const SeveralGalleries = meta.story({ args: { itemCount: 70, galleryCount: 2 } });

/** With the choice to remove metadata, from the labs feature. */
export const WithMetadataChoice = meta.story({ args: { stripMetadata: true } });

/** A single item left, which can't be removed and is sent as a message of its own. */
export const OneItem = meta.story({ args: { itemCount: 1 } });
