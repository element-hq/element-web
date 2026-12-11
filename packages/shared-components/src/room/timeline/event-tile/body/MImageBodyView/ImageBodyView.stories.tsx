/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../../.storybook/preview";
import React, { type ReactNode } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { useMockedViewModel } from "../../../../../core/viewmodel/useMockedViewModel";
import { withViewDocs } from "../../../../../../.storybook/withViewDocs";
import {
    ImageBodyView,
    ImageBodyViewPlaceholder,
    ImageBodyViewState,
    type ImageBodyViewActions,
    type ImageBodyViewSnapshot,
} from "./ImageBodyView";
import imageSrc from "../../../../../../static/image-body/install-spinner.png";
import animatedGifSrc from "../../../../../../static/image-body/install-spinner.gif";
const demoBlurhash = "LEHV6nWB2yk8pyo0adR*.7kCMdnj";
const imageBodyViewStateOptions = [ImageBodyViewState.ERROR, ImageBodyViewState.HIDDEN, ImageBodyViewState.READY];
const imageBodyViewPlaceholderOptions = [
    ImageBodyViewPlaceholder.NONE,
    ImageBodyViewPlaceholder.SPINNER,
    ImageBodyViewPlaceholder.BLURHASH,
];

const thumbnailSrc = imageSrc;

type ImageBodyViewProps = ImageBodyViewSnapshot &
    ImageBodyViewActions & {
        className?: string;
        children?: ReactNode;
    };

const ImageBodyViewWrapperImpl = ({
    onLinkClick,
    onHiddenButtonClick,
    onImageLoad,
    onImageError,
    className,
    children,
    ...snapshotProps
}: ImageBodyViewProps): ReactNode => {
    const vm = useMockedViewModel(snapshotProps, {
        onLinkClick: onLinkClick ?? fn(),
        onHiddenButtonClick: onHiddenButtonClick ?? fn(),
        onImageLoad: onImageLoad ?? fn(),
        onImageError: onImageError ?? fn(),
    });

    return (
        <ImageBodyView vm={vm} className={className}>
            {children}
        </ImageBodyView>
    );
};

const ImageBodyViewWrapper = withViewDocs(ImageBodyViewWrapperImpl, ImageBodyView);

const meta = preview.meta({
    title: "Timeline/Timeline Body/ImageBodyView",
    component: ImageBodyViewWrapper,
    tags: ["autodocs"],
    argTypes: {
        state: {
            options: imageBodyViewStateOptions,
            control: { type: "select" },
        },
        placeholder: {
            options: imageBodyViewPlaceholderOptions,
            control: { type: "select" },
        },
        className: { control: "text" },
    },
    args: {
        state: ImageBodyViewState.READY,
        alt: "Element logo",
        hiddenButtonLabel: "Show image",
        errorLabel: "Unable to show image due to error",
        src: imageSrc,
        thumbnailSrc,
        showAnimatedContentOnHover: false,
        placeholder: ImageBodyViewPlaceholder.NONE,
        blurhash: demoBlurhash,
        maxWidth: 320,
        maxHeight: 320,
        aspectRatio: "1 / 1",
        isSvg: false,
        gifLabel: undefined,
        bannerLabel: "install-spinner.png",
        tooltipLabel: undefined,
        linkUrl: imageSrc,
        linkTarget: undefined,
        className: undefined,
        children: <div>File body slot</div>,
    },
});

export const Default = meta.story();

export const Hidden = meta.story({
    args: {
        state: ImageBodyViewState.HIDDEN,
        linkUrl: undefined,
        tooltipLabel: undefined,
    },
});

export const LoadingWithSpinner = meta.story({
    args: {
        placeholder: ImageBodyViewPlaceholder.SPINNER,
    },
});

export const LoadingWithBlurhash = meta.story({
    args: {
        placeholder: ImageBodyViewPlaceholder.BLURHASH,
    },
});

export const AnimatedPreview = meta.story({
    args: {
        src: animatedGifSrc,
        thumbnailSrc,
        linkUrl: animatedGifSrc,
        showAnimatedContentOnHover: true,
        gifLabel: "GIF",
    },
});

export const ErrorState = meta.story({
    args: {
        state: ImageBodyViewState.ERROR,
        linkUrl: undefined,
        children: undefined,
    },
});

export const WithTooltip = meta.story({
    args: {
        tooltipLabel: "Tooltip image name",
    },
    // Typed explicitly: an inferred play context drags csstype into this export's declared type (TS2883)
    play: async ({ canvasElement }: { canvasElement: HTMLElement }) => {
        const canvas = within(canvasElement);
        await userEvent.hover(canvas.getByRole("img", { name: "Element logo" }));
        await expect(
            within(canvasElement.ownerDocument.body).findByText("Tooltip image name"),
        ).resolves.toBeInTheDocument();
    },
});
