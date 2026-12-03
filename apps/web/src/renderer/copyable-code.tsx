/*
Copyright 2026 Rick van Hattem

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { Fragment, type ReactNode } from "react";
import { domToReact, Text, type DOMNode } from "html-react-parser";
import { CopyableCode } from "@element-hq/web-shared-components";
import { copyPlainTextToClipboard } from "@element-hq/element-web-shared-utils";

import { hasParentMatching, isLinkCodeOrSpoiler, type RendererMap, type Replacer } from "./utils.ts";
import { type CopyableCode as Code, findCopyableCodes } from "../utils/copyableCodes.ts";

/** With more codes than this in a message, a tab stop for each would get in the way of keyboard users. */
const MAX_CODES_WITH_BUTTON = 5;

interface CodesInNode {
    codes: Code[];
    hasButton: boolean;
}

/** The codes in each text node seen so far. */
const codesByTextNode = new WeakMap<Text, CodesInNode>();

/** Returns the first top-level node of the body that `node` belongs to. */
function getFirstTopLevelNode(node: Text): DOMNode {
    let current = node as DOMNode;
    while (current.parent) current = current.parent as DOMNode;
    while (current.prev) current = current.prev as DOMNode;
    return current;
}

/** Looks for codes in a whole body at once, because their number decides whether they get a button. */
function findInBody(firstNode: DOMNode): void {
    const found: [Text, Code[]][] = [];
    const visit = (node: DOMNode): void => {
        if (node.type === "text") {
            found.push([node, findCopyableCodes(node.data)]);
        } else if (node.type === "tag" && !isLinkCodeOrSpoiler(node)) {
            node.children.forEach((child) => visit(child as DOMNode));
        }
    };
    for (let node: DOMNode | null = firstNode; node; node = node.next as DOMNode | null) visit(node);

    const total = found.reduce((sum, [, codes]) => sum + codes.length, 0);
    for (const [node, codes] of found) {
        codesByTextNode.set(node, { codes, hasButton: total <= MAX_CODES_WITH_BUTTON });
    }
}

/** Renders text next to a code with all renderers, so that pills in it still work. */
function renderRemainder(data: string, replace: Replacer): ReactNode {
    if (!data) return null;
    const node = new Text(data);
    // This text has been searched already.
    codesByTextNode.set(node, { codes: [], hasButton: false });
    return domToReact([node], { replace });
}

/**
 * Makes the numbers and codes in a message copyable with a click.
 *
 * Has to come before other renderers that replace text nodes, because the first one with a result wins. Text in links,
 * code and spoilers is left alone: a click there already does something else.
 */
export const copyableCodeRenderer: RendererMap = {
    [Node.TEXT_NODE]: (text, { replace }) => {
        if (hasParentMatching(text, isLinkCodeOrSpoiler)) return;
        if (!codesByTextNode.has(text)) findInBody(getFirstTopLevelNode(text));

        const { codes, hasButton } = codesByTextNode.get(text)!;
        if (!codes.length) return;

        return (
            <>
                {codes.map(({ code, start, end }, index) => (
                    <Fragment key={start}>
                        {renderRemainder(text.data.slice(codes[index - 1]?.end ?? 0, start), replace)}
                        <CopyableCode code={code} hasButton={hasButton} onCopy={copyPlainTextToClipboard}>
                            {text.data.slice(start, end)}
                        </CopyableCode>
                    </Fragment>
                ))}
                {renderRemainder(text.data.slice(codes[codes.length - 1].end), replace)}
            </>
        );
    },
};
