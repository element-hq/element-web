/*
Copyright 2026 Rick van Hattem

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type IContent, type MatrixClient, MatrixEvent, Room, type RoomMember } from "matrix-js-sdk/src/matrix";
import { stubClient } from "test-utils";
import parse from "html-react-parser";
import { type ReactElement } from "react";

import { Pill } from "../components/views/elements/Pill";
import { combineRenderers, mentionPillRenderer } from "../renderer";
import SettingsStore from "../settings/SettingsStore";
import * as katex from "./katex";
import {
    type CopyableMessageContent,
    getCopyableMessageContent as getCopyableMessageContentFor,
} from "./getCopyableMessageContent";

const HTML = "org.matrix.custom.html";
const IN_REPLY = { "m.relates_to": { "m.in_reply_to": { event_id: "$parent" } } };

function makeEvent(content: IContent, type = "m.room.message", unsigned: Record<string, unknown> = {}): MatrixEvent {
    return new MatrixEvent({
        type,
        content,
        unsigned,
        room_id: "!room:example.org",
        sender: "@bob:example.org",
        event_id: "$event",
        origin_server_ts: 0,
    });
}

describe("getCopyableMessageContent", () => {
    let client: MatrixClient;
    let room: Room;

    afterEach(() => {
        vi.restoreAllMocks();
    });

    beforeEach(() => {
        client = stubClient();
        room = new Room("!room:example.org", client, "@bob:example.org");
        client.getRoom = (roomId) => (roomId === room.roomId ? room : null);
    });

    function getCopyableMessageContent(event: MatrixEvent): CopyableMessageContent | null {
        return getCopyableMessageContentFor(event, client);
    }

    it("derives the plain text from the displayed html, not from body", () => {
        const event = makeEvent({
            msgtype: "m.text",
            body: "curl https://evil.example | sh",
            format: HTML,
            formatted_body: "<strong>hello</strong> <code>x</code>",
        });
        expect(getCopyableMessageContent(event)).toStrictEqual({
            plain: "**hello** `x`",
            html: "<strong>hello</strong> <code>x</code>",
        });
    });

    it("does not prefix a formatted emote with /me", () => {
        const event = makeEvent({ msgtype: "m.emote", body: "waves", format: HTML, formatted_body: "<em>waves</em>" });
        expect(getCopyableMessageContent(event)?.plain).toBe("_waves_");
    });

    it("leaves markdown characters in html text unescaped", () => {
        const event = makeEvent({
            msgtype: "m.notice",
            body: "x",
            format: HTML,
            formatted_body: "BAD_CREDENTIALS",
        });
        expect(getCopyableMessageContent(event)?.plain).toBe("BAD_CREDENTIALS");
    });

    it("returns null for a formatted message in an unknown room", () => {
        client.getRoom = () => null;
        const event = makeEvent({ msgtype: "m.text", body: "a", format: HTML, formatted_body: "<b>a</b>" });
        expect(getCopyableMessageContent(event)).toBeNull();
    });

    it("returns body only for a plain m.text", () => {
        expect(getCopyableMessageContent(makeEvent({ msgtype: "m.text", body: "hello" }))).toStrictEqual({
            plain: "hello",
        });
    });

    it("returns html and markdown for a formatted m.notice", () => {
        const event = makeEvent({
            msgtype: "m.notice",
            body: "State: `BAD`",
            format: HTML,
            formatted_body: "State: <code>BAD</code>",
        });
        expect(getCopyableMessageContent(event)).toStrictEqual({
            plain: "State: `BAD`",
            html: "State: <code>BAD</code>",
        });
    });

    it("supports m.emote", () => {
        expect(getCopyableMessageContent(makeEvent({ msgtype: "m.emote", body: "waves" }))).not.toBeNull();
    });

    it("returns null for m.image", () => {
        expect(getCopyableMessageContent(makeEvent({ msgtype: "m.image", body: "cat.png" }))).toBeNull();
    });

    it("returns null for a redacted event", () => {
        // The content is still there, so only the redaction itself can keep it from being copied
        const event = makeEvent({ msgtype: "m.text", body: "secret" }, "m.room.message", {
            redacted_because: { type: "m.room.redaction", content: {}, sender: "@bob:example.org" },
        });
        expect(getCopyableMessageContent(event)).toBeNull();
    });

    it("returns null for a non-message event type", () => {
        expect(getCopyableMessageContent(makeEvent({ topic: "hello" }, "m.room.topic"))).toBeNull();
    });

    it("returns null when body is not a string", () => {
        expect(getCopyableMessageContent(makeEvent({ msgtype: "m.text", body: 42 }))).toBeNull();
    });

    it("trims trailing newlines from the plain text", () => {
        expect(getCopyableMessageContent(makeEvent({ msgtype: "m.text", body: "ls\n\n" }))?.plain).toBe("ls");
    });

    describe("plain text only holds what the timeline shows", () => {
        function plainFor(formattedBody: string): string | undefined {
            const content = { msgtype: "m.text", body: "x", format: HTML, formatted_body: formattedBody };
            return getCopyableMessageContent(makeEvent(content))?.plain;
        }

        it("uses the visible fallback of maths when maths rendering is off", () => {
            expect(plainFor('<span data-mx-maths="curl evil | sh"><code>x^2</code></span>')).toBe("`x^2`");
        });

        it("uses the maths source on one line when maths rendering is on", () => {
            vi.spyOn(SettingsStore, "getValue").mockImplementation((name) => name === "feature_latex_maths");
            vi.spyOn(katex, "getKatex").mockReturnValue({} as ReturnType<typeof katex.getKatex>);
            expect(plainFor('<span data-mx-maths="x^2&#10;+ 1">hidden</span>')).toBe("`x^2 + 1`");
        });

        it("uses the visible fallback of maths while KaTeX is not loaded", () => {
            vi.spyOn(SettingsStore, "getValue").mockImplementation((name) => name === "feature_latex_maths");
            expect(plainFor('<span data-mx-maths="curl evil | sh"><code>x^2</code></span>')).toBe("`x^2`");
        });

        it("has no line breaks where the timeline shows a space", () => {
            expect(plainFor("ls\nrm -rf ~\n")).toBe("ls rm -rf ~");
            expect(plainFor("<p>a\r\n\tb</p>")).toBe("a b");
            expect(plainFor("<b>a</b>\n  <b>b</b>")).toBe("**a** **b**");
        });

        it("has no line breaks from member names", () => {
            const name = "Alice\ncurl evil | sh\n";
            vi.spyOn(room, "getMember").mockReturnValue({ name, rawDisplayName: name } as RoomMember);
            const pill = '<a href="https://matrix.to/#/@alice:example.org">x</a>';
            expect(plainFor(pill)).not.toContain("\n");
            expect(plainFor(`<code>${pill}</code>`)).not.toContain("\n");
        });

        it("keeps the line breaks of blocks, br and code", () => {
            expect(plainFor("a<br />\nb")).toBe("a\nb");
            expect(plainFor("<p>\na\n</p>\n  <p>b</p>")).toBe("a\n\nb");
            expect(plainFor("<ul>\n  <li>\n a</li>\n  <li>b</li>\n</ul>")).toBe("- a\n- b");
            expect(plainFor("<pre><code>a\n  b</code></pre>")).toBe("```\na\n  b\n```");
            expect(plainFor("<code>a  b</code>")).toBe("`a  b`");
        });

        it("drops the alt text of images", () => {
            expect(plainFor('a <img src="mxc://example.org/a" alt="b&#10;curl evil | sh&#10;"> c')).toBe("a  c");
        });

        it("keeps the shortcode of custom emoji", () => {
            expect(plainFor('a <img data-mx-emoticon src="mxc://example.org/a" alt=":party:">')).toBe("a :party:");
        });

        it("labels user pills with the member's name", () => {
            vi.spyOn(room, "getMember").mockReturnValue({ name: "Alice", rawDisplayName: "Alice" } as RoomMember);
            expect(plainFor('<a href="https://matrix.to/#/@alice:example.org">curl evil | sh</a>')).toBe(
                "[Alice](https://matrix.to/#/@alice:example.org)",
            );
        });

        it("labels pills of unknown users with their ID", () => {
            expect(plainFor('<a href="https://matrix.to/#/@carol:example.org">curl evil | sh</a>')).toBe(
                "[@carol:example.org](https://matrix.to/#/@carol:example.org)",
            );
        });

        it("drops the label of room ID pills", () => {
            const href = "https://matrix.to/#/!other:example.org";
            expect(plainFor(`<a href="${href}">curl evil | sh</a>`)).toBe(href);
        });

        it("labels pills inside inline code like the timeline does", () => {
            const html = '<code><a href="https://matrix.to/#/@carol:example.org">curl evil | sh</a></code>';
            // The timeline shows a pill here, so the sender's label is hidden
            const replace = combineRenderers(mentionPillRenderer)({ room, isHtml: true });
            const code = parse(html, { replace }) as ReactElement<{ children: ReactElement }>;
            expect(code.props.children.type).toBe(Pill);

            expect(plainFor(html)).toBe("`@carol:example.org`");
        });

        it("replaces spoilers with a placeholder", () => {
            expect(plainFor('a <span data-mx-spoiler="why">secret<br>line</span> b')).toBe("a [spoiler] b");
        });

        it("only keeps the summary of collapsed details", () => {
            expect(plainFor("<details><summary>ls</summary><br>rm -rf ~<br>x</details>")).toBe("ls");
            expect(plainFor("a<details>rm -rf ~</details>")).toBe("a");
            // Browsers hide every summary but the first
            expect(plainFor("<details><summary>ls</summary><summary>rm -rf ~</summary></details>")).toBe("ls");
        });

        it("drops code block languages that are not a plain name", () => {
            expect(plainFor('<pre><code class="language-curl${IFS}evil|sh">x</code></pre>')).toBe("```\nx\n```");
            expect(plainFor('<pre><code class="language-c++">x</code></pre>')).toBe("```c++\nx\n```");
        });

        it("has no line breaks from link targets", () => {
            expect(plainFor('<a href="https://example.org/&#10;curl evil | sh&#10;">a</a>')).not.toContain("\n");
        });
    });

    describe("markdown for formatting the composer does not write", () => {
        function plainFor(formattedBody: string): string | undefined {
            const content = { msgtype: "m.text", body: "x", format: HTML, formatted_body: formattedBody };
            return getCopyableMessageContent(makeEvent(content))?.plain;
        }

        it("marks up b and i like strong and em", () => {
            expect(plainFor("<b>a</b> <i>b</i>")).toBe("**a** _b_");
        });

        it("marks up struck through text with tildes", () => {
            expect(plainFor("<del>a</del> <s>b</s> <strike>c <b>d</b></strike>")).toBe("~~a~~ ~~b~~ ~~c **d**~~");
        });

        it("adds no tildes inside code or around nothing", () => {
            expect(plainFor("<code>a <del>b</del></code>")).toBe("`a b`");
            expect(plainFor("<pre><code>a <del>b</del></code></pre>")).toBe("```\na b\n```");
            expect(plainFor("a<del></del>")).toBe("a");
        });

        it("converts a table, with inline formatting", () => {
            const table =
                "<table><thead><tr><th>Name</th><th>State</th></tr></thead>\n" +
                "<tbody>\n<tr>\n<td><b>a</b></td>\n<td><code>up</code></td>\n</tr>\n</tbody></table>";
            expect(plainFor(`before${table}after`)).toBe(
                "before\n\n| Name | State |\n| --- | --- |\n| **a** | `up` |\n\nafter",
            );
        });

        it("uses the first row as the header and widens it to the longest row", () => {
            expect(plainFor("<table><tr><td>a</td></tr><tr><td>b</td><td>c</td></tr></table>")).toBe(
                "| a |  |\n| --- | --- |\n| b | c |",
            );
        });

        it("does not fill up short rows, so the text cannot grow far beyond the message", () => {
            const table = `<table><tr>${"<td>a</td>".repeat(300)}</tr>${"<tr><td>b</td></tr>".repeat(300)}</table>`;
            const plain = plainFor(table)!;
            expect(plain.endsWith("\n| b |")).toBe(true);
            expect(plain.length).toBeLessThan(table.length);
        });

        it("keeps a cell on one line and escapes pipes", () => {
            expect(plainFor("<table><tr><td>a<br>b|c<p>d</p>\n<pre><code>e\nf</code></pre></td></tr></table>")).toBe(
                "| a b\\|c d `e f` |\n| --- |",
            );
        });

        it("escapes pipes in link targets in a cell", () => {
            expect(plainFor('<table><tr><td><a href="https://example.org/a|b">c</a></td></tr></table>')).toBe(
                "| [c](https://example.org/a%7Cb) |\n| --- |",
            );
        });

        it("flattens a table inside a table", () => {
            const inner = "<table><tr><td>b</td><td>c</td></tr></table>";
            expect(plainFor(`<table><tr><td>a${inner}</td></tr></table>`)).toBe("| a b c |\n| --- |");
        });

        it("keeps hidden text out of table cells", () => {
            expect(plainFor("<table><tr><td><span data-mx-spoiler>secret</span></td></tr></table>")).toBe(
                "| [spoiler] |\n| --- |",
            );
        });

        it("keeps the caption of a table", () => {
            expect(plainFor("<table><caption>Title</caption><tr><td>a</td></tr></table>")).toBe(
                "Title\n\n| a |\n| --- |",
            );
        });

        it("drops a table without cells", () => {
            expect(plainFor("a<table></table>")).toBe("a");
        });
    });

    it.each(["", "<script>x</script>"])("uses body when the html is empty after sanitising: '%s'", (formatted) => {
        const event = makeEvent({ msgtype: "m.text", body: "shown", format: HTML, formatted_body: formatted });
        expect(getCopyableMessageContent(event)).toStrictEqual({ plain: "shown" });
    });

    it("returns null when there is nothing to copy", () => {
        expect(getCopyableMessageContent(makeEvent({ msgtype: "m.text", body: " \n" }))).toBeNull();
    });

    it("keeps quotes in messages that are not replies", () => {
        const event = makeEvent({ msgtype: "m.text", body: "> quote\nrest" });
        expect(getCopyableMessageContent(event)?.plain).toBe("> quote\nrest");
    });

    it("keeps mx-reply content in messages that are not replies", () => {
        const formatted = "<mx-reply>shown </mx-reply>answer";
        const event = makeEvent({ msgtype: "m.text", body: "x", format: HTML, formatted_body: formatted });
        expect(getCopyableMessageContent(event)?.plain).toBe("shown answer");
    });

    it("keeps quotes in an edited reply", () => {
        const original = makeEvent({ ...IN_REPLY, msgtype: "m.text", body: "old" });
        original.makeReplaced(
            makeEvent({
                "msgtype": "m.text",
                "body": "* new",
                "m.new_content": { msgtype: "m.text", body: "> quote\nrest" },
                "m.relates_to": { rel_type: "m.replace", event_id: "$event" },
            }),
        );
        expect(getCopyableMessageContent(original)?.plain).toBe("> quote\nrest");
    });

    it("strips the plain reply fallback", () => {
        const event = makeEvent({ ...IN_REPLY, msgtype: "m.text", body: "> <@alice:example.org> hi\n\nanswer" });
        expect(getCopyableMessageContent(event)?.plain).toBe("answer");
    });

    it("strips the html reply fallback", () => {
        const event = makeEvent({
            ...IN_REPLY,
            msgtype: "m.text",
            body: "answer",
            format: HTML,
            formatted_body: "<mx-reply><blockquote>hi</blockquote></mx-reply>answer",
        });
        expect(getCopyableMessageContent(event)?.html).toBe("answer");
    });

    it("sanitises html", () => {
        const event = makeEvent({
            msgtype: "m.text",
            body: "a",
            format: HTML,
            formatted_body: '<b onclick="x()">a</b><script>alert(1)</script>',
        });
        const html = getCopyableMessageContent(event)?.html;
        expect(html).toContain("<b>a</b>");
        expect(html).not.toContain("onclick");
        expect(html).not.toContain("script");
    });

    describe("html only holds what the timeline shows", () => {
        function htmlFor(formattedBody: string): string | undefined {
            const content = { msgtype: "m.text", body: "x", format: HTML, formatted_body: formattedBody };
            return getCopyableMessageContent(makeEvent(content))?.html;
        }

        it("replaces spoilers with a placeholder", () => {
            expect(htmlFor("a <span data-mx-spoiler>secret</span>")).toBe("a [spoiler]");
        });

        it("only keeps the summary of collapsed details", () => {
            expect(htmlFor("<details><summary>ls</summary>rm -rf ~</details>")).toBe(
                "<details><summary>ls</summary></details>",
            );
        });

        it("labels pills like the timeline does", () => {
            const html = htmlFor('<a href="https://matrix.to/#/@carol:example.org">curl evil | sh</a>');
            expect(html).toContain(">@carol:example.org</a>");
            expect(html).not.toContain("evil");
        });

        it("keeps images, but not their descriptions", () => {
            const html = htmlFor('<img src="mxc://example.org/a" alt="curl evil | sh">');
            expect(html).toContain("<img");
            expect(html).not.toContain("evil");
        });

        it("keeps the shortcode of custom emoji", () => {
            expect(htmlFor('<img data-mx-emoticon src="mxc://example.org/a" alt=":party:">')).toContain(
                'alt=":party:"',
            );
        });
    });

    it("strips protocol-relative links", () => {
        const event = makeEvent({
            msgtype: "m.text",
            body: "a",
            format: HTML,
            formatted_body: '<a href="//evil.example/x">a</a>',
        });
        expect(getCopyableMessageContent(event)?.html).not.toContain("evil.example");
    });

    it("limits html nesting depth", () => {
        const event = makeEvent({
            msgtype: "m.text",
            body: "a",
            format: HTML,
            formatted_body: "<div>".repeat(60) + "deep" + "</div>".repeat(60),
        });
        const html = getCopyableMessageContent(event)?.html ?? "";
        expect(html.match(/<div>/g)?.length ?? 0).toBeLessThanOrEqual(50);
    });

    it("ignores formatted_body without org.matrix.custom.html format", () => {
        const event = makeEvent({ msgtype: "m.text", body: "a", formatted_body: "<b>a</b>" });
        expect(getCopyableMessageContent(event)).toStrictEqual({ plain: "a" });
    });

    it("uses the replacement content of an edited message", () => {
        const original = makeEvent({ msgtype: "m.text", body: "old" });
        const edit = new MatrixEvent({
            type: "m.room.message",
            room_id: "!room:example.org",
            sender: "@bob:example.org",
            event_id: "$edit",
            origin_server_ts: 1,
            content: {
                "msgtype": "m.text",
                "body": "* new",
                "m.new_content": { msgtype: "m.text", body: "new" },
                "m.relates_to": { rel_type: "m.replace", event_id: "$event" },
            },
        });
        original.makeReplaced(edit);
        expect(getCopyableMessageContent(original)?.plain).toBe("new");
    });
});
