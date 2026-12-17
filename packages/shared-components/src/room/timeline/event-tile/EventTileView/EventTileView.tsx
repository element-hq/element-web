/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";
import classNames from "classnames";
import { useMergeRefs } from "react-merge-refs";
import { CheckboxInput } from "@vector-im/compound-web";

import { useEventPresentation } from "../../EventPresentation";
import { useRovingTabIndex } from "../../../../core/roving";
import type { EventTileViewClassNames, EventTileViewProps, EventTileViewSlots } from "./EventTileView.types";
import styles from "./EventTileView.module.css";

type EventTileSlotName = keyof EventTileViewSlots;

/**
 * Renders the common EventTile root and event-line structure.
 *
 * Rendering-mode branches own the timeline-specific slot placement. The
 * application supplies render-ready content; this component owns the shared
 * structure, slot boundaries, placement classes, and root behavior.
 */
export function EventTileView({
    root,
    line: lineState,
    slots,
    classNames: classNameOverrides,
    refs,
    onMouseEnter,
    onMouseLeave,
    onFocus,
    onBlur,
    onClick,
    onContextMenu,
    onPermalinkClick,
    onPermalinkContextMenu,
    onToggleSelection,
}: Readonly<EventTileViewProps>): JSX.Element {
    const Root = root.as ?? "li";
    const { layout, density } = useEventPresentation();

    const selection = root.selection;
    // While selecting, the timeline's messages are one stop in the Tab order and arrow keys move between them. Tiles
    // join the timeline's roving group only while selecting, so outside selection mode nothing changes.
    const [onRovingFocus, isRovingActive, rovingRef] = useRovingTabIndex<HTMLElement>();
    const isSelecting = !!selection;
    const rootRef = useMergeRefs([refs?.root, isSelecting ? rovingRef : null]);
    const onRootFocus = (ev: React.FocusEvent<HTMLElement>): void => {
        if (isSelecting) onRovingFocus();
        onFocus?.(ev);
    };

    /**
     * Common attributes for every direct child of the root. Not applied to notification, file and thread-list shape.
     */
    const getCommonAttributes = (): Pick<React.HTMLAttributes<HTMLElement>, "inert"> => ({
        // When in selection mode, no interaction on the tile content is allowed.
        inert: selection ? true : undefined,
    });

    const isRenderableSlot = (content: React.ReactNode): boolean =>
        content !== null && content !== undefined && typeof content !== "boolean";

    const renderSlot = (slotName: EventTileSlotName, content: React.ReactNode = slots[slotName]): React.ReactNode => {
        if (!isRenderableSlot(content)) return null;
        // The application context menu is portalled; its wrapper would become an empty flex item.
        if (slotName === "contextMenu") return <React.Fragment key={slotName}>{content}</React.Fragment>;
        // The checkbox is positioned against the body, so it lines up with the message itself rather than with a
        // reply's quote above it or a thread summary below it.
        const checkbox = slotName === "body" && selection?.selectable && (
            <span
                className={classNames(styles.selectionCheckbox, {
                    // This is necessary because for text tiles, the checkbox should be at the
                    // start of the first line (even if the message is long and wraps into many lines).
                    // For other messages, the checkbox should be vertically center.
                    [styles.selectionCheckboxCentered]: selection.centered,
                })}
            >
                {/*
                 * Hidden from assistive technology: the tile itself will carry the selected state. The
                 * tile's click handler toggles it, so the input ignores changes. Compound greys out
                 * `readOnly` checkboxes, so a no-op handler stands in for it.
                 */}
                <CheckboxInput checked={selection.selected} onChange={() => {}} tabIndex={-1} aria-hidden />
            </span>
        );

        const slotConfig: Record<EventTileSlotName, { style: string; className: keyof EventTileViewClassNames }> = {
            avatar: { style: styles.slotAvatar, className: "slotAvatar" },
            sender: { style: styles.slotSender, className: "slotSender" },
            body: { style: styles.slotBody, className: "slotBody" },
            timestamp: { style: styles.slotTimestamp, className: "slotTimestamp" },
            padlock: { style: styles.slotPadlock, className: "slotPadlock" },
            replyChain: { style: styles.slotReplyChain, className: "slotReplyChain" },
            actionBar: { style: styles.slotActionBar, className: "slotActionBar" },
            footer: { style: styles.slotFooter, className: "slotFooter" },
            threadInfo: { style: styles.slotThreadInfo, className: "slotThreadInfo" },
            receipt: { style: styles.slotReceipt, className: "slotReceipt" },
            roomAvatar: { style: styles.slotAvatar, className: "slotAvatar" },
            notificationRoomLabel: { style: styles.slotNotificationRoomLabel, className: "slotNotificationRoomLabel" },
            notificationBadge: { style: styles.slotNotificationBadge, className: "slotNotificationBadge" },
            contextMenu: { style: styles.slotContextMenu, className: "slotContextMenu" },
        };

        const { style, className } = slotConfig[slotName];

        return (
            <div
                key={slotName}
                data-testid={`event-tile-slot-${slotName}`}
                className={classNames(style, classNameOverrides?.[className])}
                {...getCommonAttributes()}
            >
                {checkbox}
                {content}
            </div>
        );
    };

    const renderSlots = (...slotNames: EventTileSlotName[]): React.ReactNode =>
        slotNames.map((slotName) => renderSlot(slotName));

    const hasReceiptSlot = isRenderableSlot(slots.receipt);

    const lineClassName = classNames(styles.line, classNameOverrides?.line, {
        [styles.lineMedia]: lineState?.media,
        [styles.lineSticker]: lineState?.sticker,
        [styles.lineEmote]: lineState?.emote,
        [styles.lineImage]: lineState?.image,
    });

    const selectionClickHandler = selection?.selectable ? (): void => onToggleSelection?.() : undefined;

    const renderRoot = (
        children: React.ReactNode,
        rootClickHandler: React.MouseEventHandler<HTMLElement> | undefined,
        rootTabIndex?: number,
    ): JSX.Element => (
        <Root
            ref={rootRef}
            className={classNames(styles.root, classNameOverrides?.root, {
                [styles.stateOwnEvent]: root.state.isOwnEvent,
                [styles.hasReceiptSlot]: hasReceiptSlot,
                [styles.stateInfo]: root.state?.info,
                [styles.stateBubbleContainer]: root.state?.bubbleContainer,
                [styles.stateLeftAlignedBubble]: root.state?.leftAlignedBubble,
                [styles.stateAlignedBetweenBubbles]: root.state?.alignedBetweenBubbles,
                [styles.stateNoBubble]: root.state?.noBubble,
                [styles.stateNoSender]: root.state?.noSender,
                [styles.stateEncryptionFailure]: root.state?.encryptionFailure,
                [styles.stateEmote]: root.state?.emote,
                [styles.stateHasReply]: root.state?.hasReply,
                [styles.stateHighlighted]: root.state?.highlighted,
                [styles.stateSelected]: root.state?.selected,
                [styles.stateEditing]: root.state?.editing,
                [styles.stateContinuation]: root.state?.continuation,
                [styles.stateLastInSection]: root.state?.lastInSection,
                [styles.stateContextual]: root.state?.contextual,
                [styles.stateActionBarFocused]: root.state?.actionBarFocused,
                [styles.statePreviewClamped]: root.state?.previewClamped,
                [styles.densityCompact]: density === "compact",
                [styles.layoutGroup]: layout === "group",
                [styles.layoutBubble]: layout === "bubble",
                [styles.layoutIrc]: layout === "irc",
                [styles.shapeThread]: root.shape === "Thread",
                [styles.shapeThreadsList]: root.shape === "ThreadsList",
                [styles.shapeCard]: root.shape === "Card",
                [styles.shapeSearch]: root.shape === "Search",
                [styles.shapeFile]: root.shape === "File",
                [styles.shapeNotification]: root.shape === "Notification",
                [styles.stateSelecting]: !!selection,
                [styles.stateSelectable]: selection?.selectable,
                // Not `stateSelected`, which is the existing state for a focused message.
                [styles.stateSelectionSelected]: selection?.selected,
            })}
            aria-live={root.ariaLive}
            aria-atomic={true}
            {...(selection && {
                // An option in the timeline's list of messages. The content is inert while selecting, and browsers
                // leave inert content out of the option's name, so the name is given as text.
                "role": "option",
                "aria-selected": selection.selected,
                "aria-disabled": selection.selectable ? undefined : true,
                "aria-label": selection.label,
            })}
            data-scroll-tokens={root.scrollToken}
            data-event-id={root.eventId}
            data-testid="event-tile"
            tabIndex={selection ? (isRovingActive ? 0 : -1) : rootTabIndex}
            onMouseEnter={onMouseEnter}
            onMouseLeave={onMouseLeave}
            onFocus={onRootFocus}
            onBlur={onBlur}
            onClick={selection ? selectionClickHandler : rootClickHandler}
        >
            {children}
        </Root>
    );

    // Thread view: sender details, line content, then footer.
    if (root.shape === "Thread") {
        return renderRoot(
            <>
                <div
                    className={classNames(styles.senderDetails, classNameOverrides?.senderDetails)}
                    {...getCommonAttributes()}
                >
                    {renderSlots("avatar", "sender")}
                </div>
                <div
                    id={root.id}
                    data-testid="event-tile-line"
                    className={lineClassName}
                    onContextMenu={onContextMenu}
                    {...getCommonAttributes()}
                >
                    {renderSlots("contextMenu", "replyChain", "body", "actionBar", "timestamp", "receipt")}
                </div>
                {renderSlot("footer")}
            </>,
            undefined,
        );
    }

    // Notification view: metadata, room avatar, and preview content.
    if (root.shape === "Notification") {
        return renderRoot(
            <>
                <div className={classNames(styles.details, classNameOverrides?.details)}>
                    {renderSlots("sender", "notificationRoomLabel", "timestamp", "notificationBadge")}
                </div>
                {slots.roomAvatar ? renderSlot("roomAvatar") : renderSlot("avatar")}
                <div id={root.id} data-testid="event-tile-line" className={lineClassName}>
                    {renderSlots("body", "threadInfo")}
                </div>
                {renderSlot("receipt")}
            </>,
            onClick,
            -1,
        );
    }

    // ThreadsList view: metadata, avatar, preview content, and action bar.
    if (root.shape === "ThreadsList") {
        return renderRoot(
            <>
                <div className={classNames(styles.details, classNameOverrides?.details)}>
                    {renderSlots("sender", "notificationRoomLabel", "timestamp", "notificationBadge")}
                </div>
                {renderSlot("avatar")}
                <div id={root.id} data-testid="event-tile-line" className={lineClassName}>
                    {renderSlots("body", "threadInfo")}
                </div>
                {renderSlot("actionBar")}
                {renderSlot("receipt")}
            </>,
            onClick,
            -1,
        );
    }

    // File view: permalink-wrapped sender details followed by the file body.
    if (root.shape === "File") {
        return renderRoot(
            <>
                <a
                    className={classNames(styles.senderDetailsLink, classNameOverrides?.senderDetailsLink)}
                    href={root.permalink ?? "#"}
                    onClick={onPermalinkClick}
                >
                    <div
                        className={classNames(styles.senderDetails, classNameOverrides?.senderDetails)}
                        onContextMenu={onPermalinkContextMenu}
                    >
                        {renderSlots("avatar", "sender", "timestamp")}
                    </div>
                </a>
                <div id={root.id} data-testid="event-tile-line" className={lineClassName} onContextMenu={onContextMenu}>
                    {renderSlots("contextMenu", "body")}
                </div>
            </>,
            undefined,
        );
    }

    // Default shape: Card, Pinned, Room, Search

    // IRC layout: the leading metadata slots precede the line content.
    if (layout === "irc") {
        return renderRoot(
            <>
                {renderSlots("timestamp", "padlock", "avatar", "sender")}
                <div
                    id={root.id}
                    data-testid="event-tile-line"
                    className={lineClassName}
                    onContextMenu={onContextMenu}
                    {...getCommonAttributes()}
                >
                    {renderSlots("contextMenu", "replyChain", "body", "actionBar", "footer", "threadInfo")}
                </div>
                {renderSlot("receipt")}
            </>,
            undefined,
            -1,
        );
    }

    // Group and bubble layouts: sender details precede the line content.
    return renderRoot(
        <>
            {renderSlots("sender", "avatar")}
            <div
                id={root.id}
                data-testid="event-tile-line"
                className={lineClassName}
                onContextMenu={onContextMenu}
                {...getCommonAttributes()}
            >
                {renderSlots("contextMenu", "timestamp", "padlock", "replyChain", "body", "actionBar")}
            </div>
            {renderSlots("footer", "threadInfo", "receipt")}
        </>,
        undefined,
        -1,
    );
}
