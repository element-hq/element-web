/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, type Ref, useCallback, useEffect, useId, useMemo, useRef } from "react";
import { Button, IconButton, InlineSpinner, Text, Tooltip } from "@vector-im/compound-web";
import classNames from "classnames";
import LinkIcon from "@vector-im/compound-design-tokens/assets/web/icons/link";
import CloseIcon from "@vector-im/compound-design-tokens/assets/web/icons/close";
import ChevronDownIcon from "@vector-im/compound-design-tokens/assets/web/icons/chevron-down";

import { type UrlPreview } from "shared-types";
import styles from "./MessageComposerUrlPreview.module.css";
import { useViewModel, type ViewModel } from "../../../core/viewmodel";
import { useI18n } from "../../../core/i18n/i18nContext";
import { Flex } from "../../../core/utils/Flex";

export interface MessageComposerUrlPreviewSnapshotEntryLoaded {
    status: "loaded";
    preview: UrlPreview;
}

export interface MessageComposerUrlPreviewSnapshotEntryLoading {
    status: "loading";
}

export interface MessageComposerUrlPreviewSnapshotEntryFailed {
    status: "failed";
}

export type MessageComposerUrlPreviewSnapshotEntryState =
    | MessageComposerUrlPreviewSnapshotEntryFailed
    | MessageComposerUrlPreviewSnapshotEntryLoaded
    | MessageComposerUrlPreviewSnapshotEntryLoading;

/**
 * An entry in the URL preview box
 */
export type MessageComposerUrlPreviewSnapshotEntry = MessageComposerUrlPreviewSnapshotEntryState & {
    /**
     * default: true
     * set to false when the preview is removed by the user
     * so the vm remembers to not show the previews list even after another computeSnapshot
     */
    include: boolean;
    /**
     * the url string that the preview is representing
     */
    matched_url: string;
};

/** How many cards are shown before the rest are hidden behind a "Show N other previews" button. */
export const MAX_PREVIEWS_WHEN_LIMITED = 3;

/** Snapshot data for rendering a URL preview attached to the composer. */
export interface MessageComposerUrlPreviewSnapshot {
    /** URL preview to render. */
    entries: MessageComposerUrlPreviewSnapshotEntry[];
    /** Content of the composer when the snapshot is computed */
    content: string;
    /** The links that are in the message body, including the ones that are removed */
    contentLinks: Set<string>;
    /** Whether the entries have been changed by removing it */
    isModified: boolean;
    /** Whether every card is shown, rather than only the first {@link MAX_PREVIEWS_WHEN_LIMITED}. Defaults to false. */
    showAllPreviews?: boolean;
}

/** Props for MessageComposerUrlPreviewView. */
export interface MessageComposerUrlPreviewProps {
    /**
     * The view model for the component.
     */
    vm: ViewModel<MessageComposerUrlPreviewSnapshot>;
    /**
     * Function to call to remove the preview of a link. The remove buttons are only shown when this is set.
     */
    removePreview?: (url: string) => void;
    /**
     * Called when removing a preview left no previews and focus was on the removed button, which is no longer on
     * the page. Lets the app move focus back to the composer rather than leaving it nowhere.
     */
    onAllRemoved?: () => void;
    /**
     * Whether the cards are hidden, leaving only the heading. Defaults to false.
     */
    collapsed?: boolean;
    /**
     * Function to call to show or hide the cards. The collapse button is only shown when this is set.
     */
    toggleCollapsed?: () => void;
    /**
     * Function to call to show every card, or only the first {@link MAX_PREVIEWS_WHEN_LIMITED} again. The cards
     * are only limited when this is set, so that the hidden ones can always be shown.
     */
    togglePreviewLimit?: () => void;
    /**
     * Extra CSS classes to apply to the component.
     */
    className?: string;
}

/** The host of a link as shown under its title, e.g. "github.com". The link itself if it cannot be parsed. */
function linkHost(link: string): string {
    try {
        return new URL(link).hostname.toLowerCase().replace(/^www\./, "");
    } catch {
        return link;
    }
}

/**
 * The square box on the left of a preview card: the preview image, else the site logo, else a link icon.
 * Loading entries show a spinner, and failed entries the link icon.
 */
function Thumbnail({ entry }: { entry: MessageComposerUrlPreviewSnapshotEntry }): JSX.Element {
    switch (entry.status) {
        case "loading":
            return (
                <Flex align="center" justify="center" className={styles.thumbnail}>
                    <InlineSpinner />
                </Flex>
            );
        case "loaded": {
            const { image, siteIcon } = entry.preview;
            if (image?.imageThumb) {
                return (
                    <Flex
                        align="center"
                        justify="center"
                        className={classNames(styles.thumbnail, styles.thumbnailImage)}
                    >
                        <img src={image.imageThumb} alt={image.alt ?? ""} />
                    </Flex>
                );
            }
            if (siteIcon) {
                return (
                    <Flex
                        align="center"
                        justify="center"
                        className={classNames(styles.thumbnail, styles.thumbnailLogo)}
                    >
                        <img src={siteIcon} alt="" />
                    </Flex>
                );
            }
            break;
        }
    }
    return (
        <Flex align="center" justify="center" className={styles.thumbnail}>
            <LinkIcon aria-hidden={true} />
        </Flex>
    );
}

/** A single preview card, with its remove button at the right end of the card. */
function UrlPreviewEntry({
    entry,
    removePreview,
    removeButtonRef,
}: {
    entry: MessageComposerUrlPreviewSnapshotEntry;
    removePreview?: (url: string) => void;
    removeButtonRef?: Ref<HTMLButtonElement>;
}): JSX.Element {
    const { translate: _t } = useI18n();
    const onRemovePreview = useCallback((): void => {
        removePreview?.(entry.matched_url);
    }, [removePreview, entry.matched_url]);

    // A failed preview has no title of its own, so it shows the host as its title and says why below it.
    const host = linkHost(entry.matched_url);
    let title: string;
    let subtitle = host;
    let showTooltipOnLink = false;
    switch (entry.status) {
        case "loaded":
            title = entry.preview.title;
            showTooltipOnLink = entry.preview.showTooltipOnLink;
            break;
        case "loading":
            title = _t("composer|url_preview|loading");
            break;
        case "failed":
            title = host;
            subtitle = _t("composer|url_preview|failed");
            break;
    }
    // Name the link in the remove label; previews without a title use the host.
    const removeLabelTitle = entry.status === "loaded" ? entry.preview.title : host;

    const anchor = (
        <Text
            as="a"
            type="body"
            weight="semibold"
            size="md"
            className={styles.title}
            href={entry.matched_url}
            target="_blank"
            rel="noreferrer noopener"
        >
            {title}
        </Text>
    );

    return (
        <Flex as="li" align="stretch" className={styles.card}>
            <Thumbnail entry={entry} />
            <Flex direction="column" align="stretch" justify="center" className={styles.text}>
                {showTooltipOnLink ? <Tooltip label={entry.matched_url}>{anchor}</Tooltip> : anchor}
                <Text as="span" size="sm" className={styles.host}>
                    {subtitle}
                </Text>
            </Flex>
            {removePreview && (
                <IconButton
                    ref={removeButtonRef}
                    size="28px"
                    onClick={onRemovePreview}
                    className={styles.removePreview}
                    aria-label={_t("composer|url_preview|remove_named", { title: removeLabelTitle })}
                >
                    <CloseIcon aria-hidden={true} />
                </IconButton>
            )}
        </Flex>
    );
}

/**
 * MessageComposerUrlPreviewView renders a preview card for each previewable URL above the message composer,
 * under a heading counting the links. When `removePreview` is set, each card has a remove button and the
 * heading has a button to remove them all.
 *
 * Removing a preview removes its focused button from the page. Focus then moves to the remove button of the
 * card that takes its place, or of the last card, so keyboard users stay in the list. When no cards are left
 * `onAllRemoved` is called instead.
 *
 * When `toggleCollapsed` is set, the heading has a button to hide the cards, leaving only the heading.
 *
 * When `togglePreviewLimit` is set and there are more than {@link MAX_PREVIEWS_WHEN_LIMITED} links, only the
 * first few cards are shown, with a button below them to show the rest.
 */
export function MessageComposerUrlPreviewView({
    vm,
    className,
    removePreview,
    onAllRemoved,
    collapsed = false,
    toggleCollapsed,
    togglePreviewLimit,
}: MessageComposerUrlPreviewProps): JSX.Element | null {
    const { translate: _t } = useI18n();
    const { entries, showAllPreviews = false } = useViewModel(vm);
    const listId = useId();
    const links = useMemo(() => entries.filter((entry) => entry.include), [entries]);

    const removeButtons = useRef(new Map<string, HTMLButtonElement>());
    // The links the last render showed, to tell which card has just been removed
    const shownLinks = useRef(links.map((entry) => entry.matched_url));

    // Removing a card removes its focused remove button, so focus falls to the page body. Element then sends
    // keyboard input to the timeline, so move focus to the card that took its place instead.
    useEffect(() => {
        const previous = shownLinks.current;
        const current = links.map((entry) => entry.matched_url);
        shownLinks.current = current;

        const removedIndex = previous.findIndex((url) => !current.includes(url));
        if (removedIndex === -1) return;
        // Leave focus alone if it is still somewhere, e.g. in the composer after deleting the link's text
        if (document.activeElement && document.activeElement !== document.body) return;

        if (current.length === 0) {
            onAllRemoved?.();
            return;
        }
        const nextLink = current[Math.min(removedIndex, current.length - 1)];
        removeButtons.current.get(nextLink)?.focus();
    }, [links, onAllRemoved]);

    const clearAll = useCallback((): void => {
        links.forEach((entry) => removePreview?.(entry.matched_url));
    }, [links, removePreview]);

    if (links.length === 0) {
        return null;
    }

    const canLimit = togglePreviewLimit !== undefined && links.length > MAX_PREVIEWS_WHEN_LIMITED;
    const visibleLinks = canLimit && !showAllPreviews ? links.slice(0, MAX_PREVIEWS_WHEN_LIMITED) : links;

    return (
        <Flex
            direction="column"
            align="stretch"
            gap="var(--cpd-space-2x)"
            className={classNames(styles.wrapper, className)}
        >
            <Flex align="center" justify="space-between" gap="var(--cpd-space-4x)">
                <Text as="div" size="sm" weight="semibold" className={styles.heading}>
                    {_t("composer|url_preview|n_links", { count: links.length })}
                </Text>
                {(removePreview || toggleCollapsed) && (
                    <Flex align="center" gap="var(--cpd-space-2x)" className={styles.headerActions}>
                        {removePreview && (
                            <Text
                                as="button"
                                type="button"
                                size="sm"
                                weight="medium"
                                className={styles.clearAll}
                                onClick={clearAll}
                            >
                                {_t("composer|url_preview|clear_all")}
                            </Text>
                        )}
                        {toggleCollapsed && (
                            <IconButton
                                size="28px"
                                className={classNames(styles.collapse, { [styles.collapsed]: collapsed })}
                                onClick={toggleCollapsed}
                                aria-expanded={!collapsed}
                                aria-controls={listId}
                                aria-label={
                                    collapsed ? _t("composer|url_preview|expand") : _t("composer|url_preview|collapse")
                                }
                            >
                                <ChevronDownIcon aria-hidden={true} />
                            </IconButton>
                        )}
                    </Flex>
                )}
            </Flex>
            <Flex
                as="ul"
                direction="column"
                align="stretch"
                gap="var(--cpd-space-2x)"
                id={listId}
                className={styles.list}
                hidden={collapsed}
            >
                {visibleLinks.map((entry) => (
                    <UrlPreviewEntry
                        key={entry.matched_url}
                        entry={entry}
                        removePreview={removePreview}
                        removeButtonRef={(button) => {
                            if (button) removeButtons.current.set(entry.matched_url, button);
                            else removeButtons.current.delete(entry.matched_url);
                        }}
                    />
                ))}
            </Flex>
            {canLimit && !collapsed && (
                <Button className={styles.limitToggle} kind="tertiary" size="md" onClick={togglePreviewLimit}>
                    {showAllPreviews
                        ? _t("composer|url_preview|show_fewer")
                        : _t("composer|url_preview|show_n_more", {
                              count: links.length - MAX_PREVIEWS_WHEN_LIMITED,
                          })}
                </Button>
            )}
        </Flex>
    );
}
