/*
Copyright 2026 Rick van Hattem

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { EventType, type MatrixClient, type MatrixEvent, MsgType, type Room } from "matrix-js-sdk/src/matrix";
import { sanitizeHtml } from "@element-hq/element-web-shared-utils";

import { checkBlockNode } from "../HtmlUtils";
import { parseHtmlMessage } from "../editor/deserialize";
import EditorModel from "../editor/model";
import { PartCreator } from "../editor/parts";
import { mdSerialize } from "../editor/serialize";
import { sanitizeHtmlParams } from "../Linkify";
import SettingsStore from "../settings/SettingsStore";
import { getKatex } from "./katex";
import { parsePermalink } from "./permalinks/Permalinks";
import { replaceTableWithMarkdown } from "./replaceTableWithMarkdown";
import { getParentEventId, stripHTMLReply, stripPlainReply } from "./Reply";

/** The parts of a text message that "Copy" puts on the clipboard. */
export interface CopyableMessageContent {
    /** The message as plain text: markdown made from `html` when present, otherwise the event's `body`. */
    plain: string;
    /** The message as sanitised HTML without hidden content, when the event carries a `formatted_body`. */
    html?: string;
}

const COPYABLE_MSGTYPES: ReadonlySet<string> = new Set([MsgType.Text, MsgType.Notice, MsgType.Emote]);

/** Give links the text and target the timeline shows: it replaces the sender's label of a pill. */
function normaliseLink(link: HTMLAnchorElement, room: Room): void {
    // Line breaks in a target are invisible, and browsers ignore them
    const href = (link.getAttribute("href") ?? "").replace(/[\p{Cc}\u2028\u2029]/gu, "");
    link.setAttribute("href", href);

    // Links in code blocks are not shown as pills, and neither are event links with their own label.
    // Links in inline code are shown as pills.
    const permalink = parsePermalink(href);
    if (!permalink || permalink.eventId || link.closest("pre")) return;
    const { userId } = permalink;
    const label = userId ? room.getMember(userId)?.name || userId : href;
    link.textContent = label.replace(/\s+/g, " ");
}

/**
 * Remove everything from sanitised message HTML that a paste would show but the timeline does not,
 * such as spoilers, image descriptions and the sender's label of a pill.
 * Otherwise a sender could put text on the clipboard that the user never saw.
 */
function removeHiddenContent(body: HTMLElement, room: Room): void {
    // Like the timeline, which shows the fallback until KaTeX is loaded
    const showsMaths = !!getKatex() && SettingsStore.getValue("feature_latex_maths");
    for (const maths of body.querySelectorAll("[data-mx-maths]")) {
        if (showsMaths) {
            const source = body.ownerDocument.createElement("code");
            source.textContent = (maths.getAttribute("data-mx-maths") ?? "").replace(/\s+/g, " ");
            maths.replaceChildren(source);
        }
        maths.removeAttribute("data-mx-maths");
    }

    // Both are hidden until the user clicks them
    body.querySelectorAll("[data-mx-spoiler]").forEach((spoiler) => spoiler.replaceWith("[spoiler]"));
    for (const details of body.querySelectorAll("details")) {
        // Browsers only show the first summary
        details.replaceChildren(details.querySelector(":scope > summary") ?? "");
    }

    for (const image of body.querySelectorAll("img")) {
        const isEmoji = image.hasAttribute("data-mx-emoticon") && /^:[\w+-]{1,64}:$/.test(image.alt);
        if (!isEmoji) image.removeAttribute("alt");
    }

    for (const code of body.querySelectorAll("code[class]")) {
        if (!/^language-[\w+#.-]+$/.test(code.className)) code.removeAttribute("class");
    }

    body.querySelectorAll("a").forEach((link) => normaliseLink(link, room));
}

/** Whether a line starts or ends next to a text node, given its sibling on that side. */
function isLineEdge(sibling: Node | null, parent: Node | null): boolean {
    if (!sibling) return !!parent && (parent.nodeName === "BODY" || checkBlockNode(parent));
    return sibling.nodeName === "BR" || checkBlockNode(sibling);
}

/**
 * Collapse whitespace like the timeline does. The markdown conversion keeps line breaks in text,
 * so a sender could otherwise put a line on the clipboard that the user saw as part of another line.
 */
function collapseWhitespace(body: HTMLElement): void {
    const texts = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
        const text = texts.currentNode as Text;
        // The timeline keeps whitespace in code
        if (text.parentElement?.closest("pre, code")) continue;

        let data = text.data.replace(/[\t\n\f\r ]+/g, " ");
        if (isLineEdge(text.previousSibling, text.parentNode)) data = data.trimStart();
        if (isLineEdge(text.nextSibling, text.parentNode)) data = data.trimEnd();
        // The conversion ignores a single line break, but not an empty text
        text.data = data || "\n";
    }
}

/** Rewrite elements that the timeline shows, but the markdown conversion does not know or writes as HTML tags. */
function adaptToMarkdownParser(body: HTMLElement): void {
    // Only custom emoji still have a description, their shortcode
    body.querySelectorAll("img").forEach((image) => image.replaceWith(image.alt));
    for (const [tag, replacement] of Object.entries({ b: "strong", i: "em" })) {
        for (const element of body.querySelectorAll(tag)) {
            const renamed = body.ownerDocument.createElement(replacement);
            renamed.append(...element.childNodes);
            element.replaceWith(renamed);
        }
    }
    for (const element of body.querySelectorAll("del, s, strike")) {
        // Markdown is not parsed in code, so tildes would change the code there
        const marker = element.textContent && !element.closest("code, pre") ? "~~" : "";
        element.replaceWith(marker, ...element.childNodes, marker);
    }
    for (const table of body.querySelectorAll("table")) {
        // A table in a cell is flattened together with that cell
        if (body.contains(table) && !table.closest("pre")) replaceTableWithMarkdown(table);
    }
    // Only still here when the message is not a reply, and then the timeline shows its content
    body.querySelectorAll("mx-reply").forEach((reply) => reply.replaceWith(...reply.childNodes));
}

/** Convert message HTML without hidden content to markdown, the same way the composer does when editing a message. */
function htmlToMarkdown(body: HTMLElement, room: Room, client: MatrixClient): string {
    collapseWhitespace(body);
    adaptToMarkdownParser(body);

    const partCreator = new PartCreator(room, client);
    // Not escaped: the text is for reading and pasting, so it should match what the timeline shows
    const parts = parseHtmlMessage(body.innerHTML, partCreator, { shouldEscape: false });
    return mdSerialize(new EditorModel(parts, partCreator)).trim();
}

/**
 * Whether an event is a text message with text to copy.
 * Cheap enough for every render, because it does not convert the content like {@link getCopyableMessageContent} does.
 * @param mxEvent the event to check
 */
export function isCopyableMessage(mxEvent: MatrixEvent): boolean {
    if (mxEvent.isRedacted() || mxEvent.getType() !== EventType.RoomMessage) return false;

    const { msgtype, body, formatted_body: formattedBody } = mxEvent.getContent();
    if (typeof msgtype !== "string" || !COPYABLE_MSGTYPES.has(msgtype) || typeof body !== "string") return false;
    return !!body.trim() || !!formattedBody;
}

/**
 * Get the text of a message for copying to the clipboard.
 * Uses the latest edit of the message, strips reply fallbacks and sanitises any HTML.
 * @param mxEvent the event to copy
 * @param client the client that knows the event's room
 * @returns the copyable content, or null when the event is not a text message, has no text, or its room is unknown
 */
export function getCopyableMessageContent(mxEvent: MatrixEvent, client: MatrixClient): CopyableMessageContent | null {
    if (!isCopyableMessage(mxEvent)) return null;

    // getContent() returns the replacement content when the message was edited
    const content = mxEvent.getContent();

    // Strip reply fallbacks only where the timeline does: a quote in any other message is part of it
    const stripReply = !mxEvent.replacingEvent() && !!getParentEventId(mxEvent);

    if (content.format === "org.matrix.custom.html" && typeof content.formatted_body === "string") {
        const formattedBody = stripReply ? stripHTMLReply(content.formatted_body) : content.formatted_body;
        const html = sanitizeHtml(formattedBody, sanitizeHtmlParams);
        // Like the timeline, use `body` when no HTML is left
        if (html) {
            const room = client.getRoom(mxEvent.getRoomId());
            // The timeline shows the HTML, not `body`. Taking the plain text from `body` would let a sender
            // put something on the clipboard that the user never saw.
            if (!room) return null;

            const { body } = new DOMParser().parseFromString(html, "text/html");
            removeHiddenContent(body, room);
            // Read before the conversion, which changes the elements
            const visibleHtml = body.innerHTML;
            return { plain: htmlToMarkdown(body, room, client), html: visibleHtml };
        }
    }

    // A trailing newline would make a terminal run a pasted command straight away
    const plain: string = (stripReply ? stripPlainReply(content.body) : content.body).trimEnd();
    return plain ? { plain } : null;
}
