/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, useEffect, useId, useRef } from "react";
import {
    Button,
    CheckboxInput,
    Field,
    IconButton,
    InlineField,
    Label,
    Root,
    Text,
    TextControl,
} from "@vector-im/compound-web";
import CloseIcon from "@vector-im/compound-design-tokens/assets/web/icons/close";
import VideoCallSolidIcon from "@vector-im/compound-design-tokens/assets/web/icons/video-call-solid";

import styles from "./GalleryUploadView.module.css";
import { type ViewModel, useViewModel } from "../../../core/viewmodel";
import { Flex } from "../../../core/utils/Flex";
import { useI18n } from "../../../core/i18n/i18nContext";

/** An image or video to send in a gallery. */
export interface GalleryUploadItem {
    /** Identifies the item among the others. */
    id: string;
    /** The name of the file. */
    name: string;
    /** Whether the item is an image or a video. */
    kind: "image" | "video";
    /** A URL to preview the item from, e.g. an object URL for the file. */
    url: string;
}

/** Snapshot data for the preview of a gallery about to be sent. */
export interface GalleryUploadViewSnapshot {
    /** The items to send, in order. */
    items: GalleryUploadItem[];
    /** The caption as typed so far. */
    caption: string;
    /** How many of the attached files can't go in a gallery, and are sent as messages of their own. */
    otherFileCount: number;
    /** How many galleries the items are sent as, when there are more than one gallery can hold. */
    galleryCount: number;
    /**
     * Whether to remove location and other metadata from the items before sending them. Undefined if the choice is
     * not offered.
     */
    stripMetadata?: boolean;
}

/** User actions emitted by the preview of a gallery about to be sent. */
export interface GalleryUploadViewActions {
    /** Invoked when the user removes an item from the gallery. */
    removeItem: (id: string) => void;
    /** Invoked when the user edits the caption. */
    setCaption: (caption: string) => void;
    /** Invoked when the user changes whether to remove metadata. */
    setStripMetadata: (stripMetadata: boolean) => void;
    /** Invoked when the user sends the gallery. */
    send: () => void;
    /** Invoked when the user goes back to sending the files one by one. */
    back: () => void;
}

/** View model contract for the preview of a gallery about to be sent. */
export type GalleryUploadViewModel = ViewModel<GalleryUploadViewSnapshot, GalleryUploadViewActions>;

interface GalleryUploadViewProps {
    /**
     * The view model for the preview.
     */
    vm: GalleryUploadViewModel;
}

/**
 * Previews the images and videos about to be sent as one gallery, lets the user remove any of them and add a
 * caption, and sends them.
 *
 * @example
 * ```tsx
 * <GalleryUploadView vm={galleryUploadViewModel} />
 * ```
 */
export function GalleryUploadView({ vm }: Readonly<GalleryUploadViewProps>): JSX.Element {
    const { translate: _t } = useI18n();
    const { items, caption, otherFileCount, galleryCount, stripMetadata } = useViewModel(vm);
    const stripMetadataId = useId();
    // Removing every item would leave nothing to send
    const canRemove = items.length > 1;

    const removeButtons = useRef(new Map<string, HTMLButtonElement>());
    const captionRef = useRef<HTMLInputElement>(null);
    // The item whose remove button to focus once the item before or after it is removed
    const focusAfterRemove = useRef<string | undefined>(undefined);
    useEffect(() => {
        const id = focusAfterRemove.current;
        if (id === undefined) return;
        focusAfterRemove.current = undefined;
        // Once one item is left it can't be removed, so focus the caption instead
        (removeButtons.current.get(id) ?? captionRef.current)?.focus();
    }, [items]);

    const removeItem = (id: string): void => {
        const index = items.findIndex((item) => item.id === id);
        focusAfterRemove.current = (items[index + 1] ?? items[index - 1])?.id;
        vm.removeItem(id);
    };

    return (
        <Root
            className={styles.form}
            onSubmit={(e) => {
                e.preventDefault();
                vm.send();
            }}
        >
            <ul className={styles.grid} aria-label={_t("upload_file|gallery_items")}>
                {items.map((item) => (
                    <li key={item.id} className={styles.tile}>
                        {item.kind === "image" ? (
                            <img className={styles.media} src={item.url} alt={item.name} />
                        ) : (
                            <>
                                <video
                                    className={styles.media}
                                    src={item.url}
                                    aria-label={item.name}
                                    preload="metadata"
                                    muted
                                />
                                <VideoCallSolidIcon className={styles.videoIcon} aria-hidden />
                            </>
                        )}
                        {canRemove && (
                            <IconButton
                                type="button"
                                className={styles.remove}
                                size="28px"
                                kind="secondary"
                                aria-label={_t("upload_file|gallery_remove_item", { name: item.name })}
                                tooltip={_t("upload_file|gallery_remove_item", { name: item.name })}
                                onClick={() => removeItem(item.id)}
                                ref={(button) => {
                                    if (button) removeButtons.current.set(item.id, button);
                                    return () => {
                                        removeButtons.current.delete(item.id);
                                    };
                                }}
                            >
                                <CloseIcon />
                            </IconButton>
                        )}
                    </li>
                ))}
            </ul>
            <Field name="caption">
                <Label>{_t("upload_file|gallery_caption")}</Label>
                {/* Focus the caption first, so that Enter sends the gallery rather than removing an item */}
                <TextControl
                    ref={captionRef}
                    value={caption}
                    onChange={(e) => vm.setCaption(e.target.value)}
                    autoFocus
                />
            </Field>
            {galleryCount > 1 && (
                <Text size="sm" className={styles.note}>
                    {_t("upload_file|gallery_split", { count: galleryCount })}
                </Text>
            )}
            {otherFileCount > 0 && (
                <Text size="sm" className={styles.note}>
                    {_t("upload_file|gallery_other_files", { count: otherFileCount })}
                </Text>
            )}
            {stripMetadata !== undefined && (
                <InlineField
                    name="strip-metadata"
                    control={
                        <CheckboxInput
                            id={stripMetadataId}
                            checked={stripMetadata}
                            onChange={(e) => vm.setStripMetadata(e.target.checked)}
                        />
                    }
                >
                    <Label htmlFor={stripMetadataId}>{_t("upload_file|strip_metadata")}</Label>
                </InlineField>
            )}
            <Flex justify="end" gap="var(--cpd-space-4x)" className={styles.buttons}>
                <Button type="button" kind="secondary" size="md" onClick={vm.back}>
                    {_t("action|back")}
                </Button>
                <Button type="submit" kind="primary" size="md">
                    {_t("upload_file|gallery_send", { count: items.length })}
                </Button>
            </Flex>
        </Root>
    );
}
