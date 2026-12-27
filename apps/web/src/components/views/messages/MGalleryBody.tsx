/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, type ReactNode, useEffect } from "react";
import { logger } from "matrix-js-sdk/src/logger";
import { ImageErrorIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import { GalleryBodyView, UnknownBodyView, useCreateAutoDisposedViewModel } from "@element-hq/web-shared-components";

import { type IBodyProps } from "./IBodyProps";
import MessageEvent from "./MessageEvent";
import { TextualBodyFactory } from "./TextualBodyFactory";
import { GalleryBodyViewModel } from "../../../viewmodels/message-body/GalleryBodyViewModel";
import {
    getGalleryItemEvents,
    getGalleryItems,
    getMediaEventKey,
    hasGalleryCaption,
} from "../../../utils/media/galleryEvents";
import { _t } from "../../../languageHandler";
import { ModuleApi } from "../../../modules/Api";

/** Height to scale images to when the gallery has more than one item, as they share the space. */
const GALLERY_IMAGE_HEIGHT = 160;

/**
 * Body for a gallery message (MSC4274): several images, videos, audio clips or files sent together,
 * with an optional caption.
 *
 * Each item is shown by the body for its own msgtype, through {@link MessageEvent}, so it gets the same
 * mimetype checks, decryption, media visibility and lightbox as a single media message. Content without
 * a list of items is shown like an unknown message.
 */
export function MGalleryBody(props: Readonly<IBodyProps>): JSX.Element {
    const content = props.mxEvent.getContent();

    if (getGalleryItems(content) === null) {
        return <UnknownBodyView text={content.body} ref={props.ref} className="mx_UnknownBody" />;
    }
    return <GalleryBody {...props} />;
}

function GalleryBody(props: Readonly<IBodyProps>): JSX.Element {
    const { mxEvent } = props;
    // An export is a static page, so it shows every item rather than a button to show them
    const vm = useCreateAutoDisposedViewModel(() => new GalleryBodyViewModel({ mxEvent, expanded: props.forExport }));

    // An edit replaces the content of the same event, so follow the content as well as the event
    const content = mxEvent.getContent();
    useEffect(() => {
        vm.setEvent(mxEvent);
    }, [mxEvent, content, props.replacingEventId, vm]);

    const items = getGalleryItemEvents(mxEvent);
    const maxImageHeight = items.length > 1 ? GALLERY_IMAGE_HEIGHT : props.maxImageHeight;

    const renderItem = (index: number): ReactNode => {
        const itemEvent = items[index];
        if (!itemEvent) return null;
        // Each item goes through the module message renderers like a single media message, so that modules which
        // gate media, e.g. to scan or blur it, see every item
        return (
            <GalleryItemErrorBoundary key={getMediaEventKey(itemEvent)}>
                {ModuleApi.instance.customComponents.renderMessage({ mxEvent: itemEvent }, () => (
                    <MessageEvent
                        mxEvent={itemEvent}
                        forExport={props.forExport}
                        maxImageHeight={maxImageHeight}
                        permalinkCreator={props.permalinkCreator}
                        inhibitInteraction={props.inhibitInteraction}
                    />
                ))}
            </GalleryItemErrorBoundary>
        );
    };

    return (
        <GalleryBodyView
            vm={vm}
            renderItem={renderItem}
            className="mx_MGalleryBody mx_EventTile_content"
            tileClassName="mx_MGalleryBody_tile"
            id={props.id}
            ref={props.ref}
        >
            {hasGalleryCaption(mxEvent.getContent()) && (
                <TextualBodyFactory {...props} ref={undefined} id={undefined} />
            )}
        </GalleryBodyView>
    );
}

interface GalleryItemErrorBoundaryState {
    hasError: boolean;
}

/**
 * Shows an error in place of a gallery item that fails to render, so that the other items still show.
 */
class GalleryItemErrorBoundary extends React.Component<{ children: ReactNode }, GalleryItemErrorBoundaryState> {
    public state: GalleryItemErrorBoundaryState = { hasError: false };

    public static getDerivedStateFromError(): GalleryItemErrorBoundaryState {
        return { hasError: true };
    }

    public componentDidCatch(error: Error): void {
        logger.error("Failed to render a gallery item", error);
    }

    public render(): ReactNode {
        if (this.state.hasError) {
            return (
                <span className="mx_MGalleryBody_itemError">
                    <ImageErrorIcon width="16" height="16" />
                    {_t("timeline|error_rendering_message")}
                </span>
            );
        }
        return this.props.children;
    }
}
