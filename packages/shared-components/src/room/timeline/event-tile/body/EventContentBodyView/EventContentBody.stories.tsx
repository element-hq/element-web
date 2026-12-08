/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import preview from "../../../../../../.storybook/preview";
import React, { type JSX } from "react";
import { useMockedViewModel } from "../../../../../core/viewmodel/useMockedViewModel";
import { EventContentBodyView, type EventContentBodyViewSnapshot } from "./EventContentBodyView";
import styles from "./EventContentBody.module.css";
import { withViewDocs } from "../../../../../../.storybook/withViewDocs";

type EventContentBodyStoryProps = EventContentBodyViewSnapshot & {
    as: "div" | "span";
};

const EventContentBodyWrapperImpl = ({ as, ...snapshot }: EventContentBodyStoryProps): JSX.Element => {
    const vm = useMockedViewModel(snapshot, {});
    return <EventContentBodyView vm={vm} as={as} />;
};
const EventContentBodyWrapper = withViewDocs(EventContentBodyWrapperImpl, EventContentBodyView);

const meta = preview.meta({
    title: "Timeline/Timeline Body/EventContentBody",
    component: EventContentBodyWrapper,
    tags: ["autodocs"],
    args: {
        as: "div",
        className: styles.EventTile_body,
        dir: "auto",
    },
});

export const PlainText = meta.story({
    args: {
        body: "Hello, this is a plain text message.",
        className: styles.EventTile_body,
    },
});

export const BigEmoji = meta.story({
    args: {
        body: [
            <span key="wave" className={styles.Emoji} title=":wave:">
                👋
            </span>,
            <span key="smile" className={styles.Emoji} title=":smile:">
                😊
            </span>,
        ],
        className: `${styles.EventTile_body} ${styles.EventTile_bigEmoji}`,
    },
});

export const HtmlContent = meta.story({
    args: {
        body: "This is bold and italic text with a link.",
        formattedBody:
            "<p>This is <strong>bold</strong> and <em>italic</em> text with a <a href='https://matrix.org'>link</a>.</p>",
        className: `${styles.EventTile_body} ${styles.markdownBody}`,
    },
});

export const CodeBlock = meta.story({
    args: {
        body: 'function hello() {\n  console.log("Hello, world!");\n}',
        formattedBody: '<pre><code>function hello() {\n  console.log("Hello, world!");\n}</code></pre>',
        className: `${styles.EventTile_body} ${styles.markdownBody}`,
    },
});

export const AsSpan = meta.story({
    args: {
        as: "span",
        body: "This is rendered as a span element.",
        className: styles.EventTile_body,
    },
});

export const WithHighlight = meta.story({
    args: {
        body: "Message with a highlighted word.",
        formattedBody: `Message with a <span class="${styles.EventTile_searchHighlight}">highlighted</span> word.`,
        className: styles.EventTile_body,
    },
});
