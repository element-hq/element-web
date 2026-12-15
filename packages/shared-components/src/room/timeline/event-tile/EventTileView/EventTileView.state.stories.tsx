/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../../.storybook/preview";
import React from "react";

import { storyHelpers } from "./EventTileView.stories";

const {
    bubbleGlobals,
    EventTileViewStory,
    eventTileStoryDefaults,
    groupGlobals,
    ircGlobals,
    StoryDecryptionFailureBody,
    StoryDecryptionFailurePadlock,
    StoryMessageComposer,
    StoryEditedMessageBody,
    StoryEmoteBody,
    StoryFileBody,
    StoryHighlightedBody,
    StoryInformationalBody,
    StoryLinkedTimestamp,
    StoryPadlock,
    StoryMediaBody,
    StoryNotificationBadge,
    StoryOngoingCallBody,
    StoryPreviewBody,
    StoryShortBody,
    StoryReplyChain,
    StoryStickerBody,
    StoryThreadListActionBar,
    StoryThreadListInfo,
    shapeDescriptionParameters,
} = storyHelpers;

const meta = preview.meta({
    title: "Timeline/EventTileView/States",
    component: EventTileViewStory,
    tags: ["autodocs"],
    render: (args) => <EventTileViewStory {...args} />,
    // Keep the States docs page focused on the slots table while providing an
    // overview of the state variants shown below.
    parameters: {
        docs: {
            description: {
                component:
                    "State variants for EventTileView using application-shaped slot fixtures. Each story demonstrates a specific interaction, event, or layout state.",
            },
        },
    },
    argTypes: {
        shape: { table: { disable: true } },
        containerWidth: { table: { disable: true } },
        showSenderAndAvatar: { table: { disable: true } },
        hideTimestamp: { table: { disable: true } },
        classNames: { table: { disable: true } },
        state: { table: { disable: true } },
        line: { table: { disable: true } },
        roomMessages: { table: { disable: true } },
        searchMessages: { table: { disable: true } },
        onMouseEnter: { table: { disable: true } },
        onMouseLeave: { table: { disable: true } },
        onFocus: { table: { disable: true } },
        onBlur: { table: { disable: true } },
        onClick: { table: { disable: true } },
        onContextMenu: { table: { disable: true } },
        onPermalinkClick: { table: { disable: true } },
        onPermalinkContextMenu: { table: { disable: true } },
        refs: { table: { disable: true } },
        slots: { table: { category: "Slots" } },
    },
    args: {
        shape: "Room",
        state: {},
        ...eventTileStoryDefaults,
    },
});

const interactiveTags = ["skip-test", "!snapshot"];
const visualTags = ["!dev", "!autodocs", "snapshot"];

const minimalRoomSlots = {
    body: eventTileStoryDefaults.slots.body,
};

const threadStateSlots = {
    sender: eventTileStoryDefaults.slots.sender,
    avatar: eventTileStoryDefaults.slots.avatar,
    body: eventTileStoryDefaults.slots.body,
    timestamp: <StoryLinkedTimestamp />,
};

const searchStateSlots = {
    sender: eventTileStoryDefaults.slots.sender,
    avatar: eventTileStoryDefaults.slots.avatar,
    body: eventTileStoryDefaults.slots.body,
    timestamp: <StoryLinkedTimestamp />,
};

export const HighlightedThread = meta.story({
    tags: interactiveTags,
    ...shapeDescriptionParameters("Thread", "State variant: the event is highlighted for search or navigation focus."),
    args: {
        shape: "Thread",
        state: { highlighted: true },
        slots: threadStateSlots,
    },
});

export const HighlightedSearch = meta.story({
    tags: interactiveTags,
    ...shapeDescriptionParameters("Search", "State variant: the matching search event is highlighted."),
    args: {
        shape: "Search",
        state: { highlighted: true },
        slots: { ...searchStateSlots, body: <StoryHighlightedBody /> },
    },
});

export const SelectedThread = meta.story({
    tags: interactiveTags,
    ...shapeDescriptionParameters("Thread", "State variant: the event is selected."),
    args: {
        shape: "Thread",
        state: { selected: true },
        slots: threadStateSlots,
    },
});

export const SelectedRoom = meta.story({
    tags: interactiveTags,
    ...shapeDescriptionParameters("Room", "State variant: the event is selected in the room timeline."),
    args: {
        shape: "Room",
        roomMessages: "alice",
        state: { selected: true, hasReply: false },
        slots: { ...minimalRoomSlots, body: <StoryEditedMessageBody /> },
    },
});

export const ActionBarFocused = meta.story({
    tags: interactiveTags,
    ...shapeDescriptionParameters("Room", "State variant: keyboard focus keeps the action bar visible."),
    args: {
        shape: "Room",
        roomMessages: "alice",
        state: { actionBarFocused: true, hasReply: false },
        slots: {
            sender: eventTileStoryDefaults.slots.sender,
            avatar: eventTileStoryDefaults.slots.avatar,
            body: eventTileStoryDefaults.slots.body,
            timestamp: eventTileStoryDefaults.slots.timestamp,
            actionBar: eventTileStoryDefaults.slots.actionBar,
        },
    },
});

export const PreviewClamped = meta.story({
    tags: interactiveTags,
    ...shapeDescriptionParameters(
        "ThreadsList",
        "State variant: the preview body is clamped to its application limit.",
    ),
    args: {
        shape: "ThreadsList",
        state: { previewClamped: true },
        slots: {
            sender: eventTileStoryDefaults.slots.sender,
            avatar: eventTileStoryDefaults.slots.avatar,
            body: <StoryPreviewBody />,
            timestamp: <StoryLinkedTimestamp />,
            notificationBadge: <StoryNotificationBadge />,
            threadInfo: <StoryThreadListInfo />,
            actionBar: <StoryThreadListActionBar />,
        },
    },
});

export const Informational = meta.story({
    tags: interactiveTags,
    ...shapeDescriptionParameters("Room", "State variant: an informational event uses the textual-event body."),
    args: {
        shape: "Room",
        roomMessages: "informational",
        state: { hasReply: false },
        slots: { body: <StoryInformationalBody /> },
    },
});

export const EncryptionFailure = meta.story({
    tags: interactiveTags,
    ...shapeDescriptionParameters("Room", "State variant: the event shows a decryption failure body and padlock."),
    args: {
        shape: "Room",
        roomMessages: "alice",
        state: { encryptionFailure: true, hasReply: false },
        slots: {
            body: <StoryDecryptionFailureBody />,
            padlock: <StoryDecryptionFailurePadlock />,
        },
    },
});

export const ReplyChain = meta.story({
    tags: interactiveTags,
    ...shapeDescriptionParameters("Room", "State variant: the event includes the reply-chain slot."),
    args: {
        shape: "Room",
        roomMessages: "alice",
        state: { hasReply: true },
        slots: {
            ...minimalRoomSlots,
            padlock: <StoryPadlock />,
            replyChain: <StoryReplyChain />,
        },
    },
});

export const BubbleContainer = meta.story({
    tags: interactiveTags,
    globals: bubbleGlobals,
    ...shapeDescriptionParameters("Room", "Layout variant: the Room event is rendered as a bubble container."),
    args: {
        shape: "Room",
        roomMessages: "bob",
        showSenderAndAvatar: false,
        state: { bubbleContainer: true, hasReply: false },
        slots: {
            body: <StoryInformationalBody>Security verification event.</StoryInformationalBody>,
        },
    },
});

export const BubbleBoundaries = meta.story({
    tags: interactiveTags,
    globals: bubbleGlobals,
    ...shapeDescriptionParameters("Room", "Layout variant: the Room story shows bubble grouping boundaries."),
    args: {
        shape: "Room",
        roomMessages: "threeEach",
        state: { hasReply: false },
        slots: { body: <StoryShortBody /> },
    },
});

export const LeftAlignedBubble = meta.story({
    tags: interactiveTags,
    globals: bubbleGlobals,
    ...shapeDescriptionParameters("Room", "Layout variant: the Room event is aligned to the left bubble edge."),
    args: {
        shape: "Room",
        roomMessages: "bob",
        showSenderAndAvatar: false,
        state: { leftAlignedBubble: true, hasReply: false },
        slots: {
            body: <StoryInformationalBody>Alex started a voice call.</StoryInformationalBody>,
        },
    },
});

export const LeftAlignedBubbleCallTile = meta.story({
    tags: interactiveTags,
    globals: bubbleGlobals,
    ...shapeDescriptionParameters(
        "Room",
        "Layout variant: an ongoing call tile in the left-aligned bubble column. The tile provides its own padding, which the bubble shell must not override.",
    ),
    args: {
        shape: "Room",
        roomMessages: "bob",
        showSenderAndAvatar: false,
        state: { leftAlignedBubble: true, hasReply: false },
        // The application suppresses the timestamp for RTC notification tiles
        // (getShouldShowTimestamp checks isRtcNotification), so the story must
        // not render one either.
        hideTimestamp: true,
        slots: { body: <StoryOngoingCallBody /> },
    },
});

export const AlignedBetweenBubbles = meta.story({
    tags: interactiveTags,
    globals: bubbleGlobals,
    ...shapeDescriptionParameters("Room", "Layout variant: the Room event is aligned between message bubbles."),
    args: {
        shape: "Room",
        roomMessages: "alignedBetween",
        state: { hasReply: false },
        slots: { body: <StoryShortBody /> },
    },
});

export const NoSender = meta.story({
    tags: interactiveTags,
    ...shapeDescriptionParameters("Room", "State variant: the sender and avatar presentation is suppressed."),
    args: {
        shape: "Room",
        roomMessages: "bob",
        state: { noSender: true, hasReply: false },
        slots: minimalRoomSlots,
    },
});

export const Editing = meta.story({
    tags: interactiveTags,
    ...shapeDescriptionParameters("Room", "State variant: the event body is replaced by the message composer."),
    args: {
        shape: "Room",
        roomMessages: "alice",
        state: { editing: true, hasReply: false },
        slots: { ...minimalRoomSlots, body: <StoryMessageComposer /> },
    },
});

export const Emote = meta.story({
    tags: interactiveTags,
    ...shapeDescriptionParameters("Room", "State variant: the body is presented as an emote without a bubble."),
    args: {
        shape: "Room",
        roomMessages: "bob",
        line: { emote: true },
        state: { emote: true, noBubble: true, hasReply: false },
        slots: { ...minimalRoomSlots, body: <StoryEmoteBody /> },
    },
});

export const Media = meta.story({
    tags: interactiveTags,
    ...shapeDescriptionParameters("Room", "State variant: the body renders an image event."),
    args: {
        shape: "Room",
        roomMessages: "media",
        line: { media: true, image: true },
        state: { hasReply: false },
        slots: { ...minimalRoomSlots, body: <StoryMediaBody /> },
    },
});

export const MediaBodyBoundaries = meta.story({
    name: "Media body boundaries",
    tags: interactiveTags,
    globals: bubbleGlobals,
    ...shapeDescriptionParameters(
        "Room",
        "Layout variant: audio, voice and file bodies paint the bubble, so they take its corners at each grouping boundary.",
    ),
    args: {
        shape: "Room",
        roomMessages: "threeEach",
        line: { media: true },
        state: { hasReply: false },
        // Only the file panel has a download button under the file
        slots: { body: <StoryFileBody showDownload={false} /> },
    },
});

export const Sticker = meta.story({
    tags: interactiveTags,
    ...shapeDescriptionParameters("Room", "State variant: the body renders a sticker event."),
    args: {
        shape: "Room",
        roomMessages: "alice",
        line: { sticker: true },
        state: { hasReply: false },
        slots: { ...minimalRoomSlots, body: <StoryStickerBody /> },
    },
});

export const HighlightedThreadGroup = meta.story({
    name: "Highlighted thread - Group - Default",
    tags: visualTags,
    globals: groupGlobals,
    parameters: HighlightedThread.input.parameters,
    args: HighlightedThread.input.args,
});

export const SelectedThreadGroup = meta.story({
    name: "Selected thread - Group - Default",
    tags: visualTags,
    globals: groupGlobals,
    parameters: SelectedThread.input.parameters,
    args: SelectedThread.input.args,
});

export const HighlightedSearchGroup = meta.story({
    name: "Highlighted search - Group - Default",
    tags: visualTags,
    globals: groupGlobals,
    parameters: HighlightedSearch.input.parameters,
    args: HighlightedSearch.input.args,
});

export const SelectedRoomGroup = meta.story({
    name: "Selected room - Group - Default",
    tags: visualTags,
    globals: groupGlobals,
    parameters: SelectedRoom.input.parameters,
    args: SelectedRoom.input.args,
});

export const ActionBarFocusedGroup = meta.story({
    name: "Action bar focused - Group - Default",
    tags: visualTags,
    globals: groupGlobals,
    parameters: ActionBarFocused.input.parameters,
    args: ActionBarFocused.input.args,
});

export const PreviewClampedGroup = meta.story({
    name: "Preview clamped - Group",
    tags: visualTags,
    globals: groupGlobals,
    parameters: PreviewClamped.input.parameters,
    args: PreviewClamped.input.args,
});

export const InformationalBubble = meta.story({
    name: "Informational - Bubble - Default",
    tags: visualTags,
    globals: bubbleGlobals,
    parameters: Informational.input.parameters,
    args: Informational.input.args,
});

export const InformationalGroup = meta.story({
    name: "Informational - Group - Default",
    tags: visualTags,
    globals: groupGlobals,
    parameters: Informational.input.parameters,
    args: Informational.input.args,
});

export const InformationalIrc = meta.story({
    name: "Informational - IRC - Default",
    tags: visualTags,
    globals: ircGlobals,
    parameters: Informational.input.parameters,
    args: Informational.input.args,
});

export const EncryptionFailureBubble = meta.story({
    name: "Encryption failure - Bubble - Default",
    tags: visualTags,
    globals: bubbleGlobals,
    parameters: EncryptionFailure.input.parameters,
    args: EncryptionFailure.input.args,
});

export const EncryptionFailureGroup = meta.story({
    name: "Encryption failure - Group - Default",
    tags: visualTags,
    globals: groupGlobals,
    parameters: EncryptionFailure.input.parameters,
    args: EncryptionFailure.input.args,
});

export const ReplyChainBubble = meta.story({
    name: "Reply chain - Bubble - Default",
    tags: visualTags,
    globals: bubbleGlobals,
    parameters: ReplyChain.input.parameters,
    args: ReplyChain.input.args,
});

export const ReplyChainGroup = meta.story({
    name: "Reply chain - Group - Default",
    tags: visualTags,
    globals: groupGlobals,
    parameters: ReplyChain.input.parameters,
    args: ReplyChain.input.args,
});

export const BubbleContainerBubble = meta.story({
    name: "Bubble container - Bubble - Default",
    tags: visualTags,
    globals: bubbleGlobals,
    parameters: BubbleContainer.input.parameters,
    args: BubbleContainer.input.args,
});

export const BubbleBoundariesBubble = meta.story({
    name: "Bubble boundaries - Bubble - Default",
    tags: visualTags,
    globals: bubbleGlobals,
    parameters: BubbleBoundaries.input.parameters,
    args: BubbleBoundaries.input.args,
});

export const BubbleContainerGroup = meta.story({
    name: "Bubble container - Group - Default",
    tags: visualTags,
    globals: groupGlobals,
    parameters: BubbleContainer.input.parameters,
    args: BubbleContainer.input.args,
});

export const BubbleContainerIrc = meta.story({
    name: "Bubble container - IRC - Default",
    tags: visualTags,
    globals: ircGlobals,
    parameters: BubbleContainer.input.parameters,
    args: BubbleContainer.input.args,
});

export const LeftAlignedBubbleVisual = meta.story({
    name: "Left-aligned bubble - Bubble - Default",
    tags: visualTags,
    globals: bubbleGlobals,
    parameters: LeftAlignedBubble.input.parameters,
    args: LeftAlignedBubble.input.args,
});

export const LeftAlignedBubbleCallTileVisual = meta.story({
    name: "Left-aligned bubble call tile - Bubble - Default",
    tags: visualTags,
    globals: bubbleGlobals,
    parameters: LeftAlignedBubbleCallTile.input.parameters,
    args: LeftAlignedBubbleCallTile.input.args,
});

export const AlignedBetweenBubblesVisual = meta.story({
    name: "Aligned between bubbles - Bubble - Default",
    tags: visualTags,
    globals: bubbleGlobals,
    parameters: AlignedBetweenBubbles.input.parameters,
    args: AlignedBetweenBubbles.input.args,
});

export const NoSenderVisual = meta.story({
    name: "No sender - Bubble - Default",
    tags: visualTags,
    globals: bubbleGlobals,
    parameters: NoSender.input.parameters,
    args: NoSender.input.args,
});

export const EditingBubble = meta.story({
    name: "Editing - Bubble - Default",
    tags: visualTags,
    globals: bubbleGlobals,
    parameters: Editing.input.parameters,
    args: Editing.input.args,
});

export const EditingGroup = meta.story({
    name: "Editing - Group - Default",
    tags: visualTags,
    globals: groupGlobals,
    parameters: Editing.input.parameters,
    args: Editing.input.args,
});

export const EditingIrc = meta.story({
    name: "Editing - IRC - Default",
    tags: visualTags,
    globals: ircGlobals,
    parameters: Editing.input.parameters,
    args: Editing.input.args,
});

export const EmoteBubble = meta.story({
    name: "Emote - Bubble - Default",
    tags: visualTags,
    globals: bubbleGlobals,
    parameters: Emote.input.parameters,
    args: Emote.input.args,
});

export const EmoteIrc = meta.story({
    name: "Emote - IRC - Default",
    tags: visualTags,
    globals: ircGlobals,
    parameters: Emote.input.parameters,
    args: Emote.input.args,
});

export const MediaBubble = meta.story({
    name: "Media - Bubble - Default",
    tags: visualTags,
    globals: bubbleGlobals,
    parameters: Media.input.parameters,
    args: Media.input.args,
});

export const MediaBodyBoundariesBubble = meta.story({
    name: "Media body boundaries - Bubble - Default",
    tags: visualTags,
    globals: bubbleGlobals,
    parameters: MediaBodyBoundaries.input.parameters,
    args: MediaBodyBoundaries.input.args,
});

export const MediaGroup = meta.story({
    name: "Media - Group - Default",
    tags: visualTags,
    globals: groupGlobals,
    args: Media.input.args,
});

export const MediaIrc = meta.story({
    name: "Media - IRC - Default",
    tags: visualTags,
    globals: ircGlobals,
    args: Media.input.args,
});

export const StickerBubble = meta.story({
    name: "Sticker - Bubble - Default",
    tags: visualTags,
    globals: bubbleGlobals,
    parameters: Sticker.input.parameters,
    args: Sticker.input.args,
});
