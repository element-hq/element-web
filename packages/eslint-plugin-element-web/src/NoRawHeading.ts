/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Rule } from "./ast.ts";

const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);

/**
 * Forbids raw `<h1>`-`<h6>` elements in favour of Compound's `<Heading>`.
 *
 * `react/forbid-elements` can't do this while `jsx-a11y.polymorphicPropName` is set,
 * as it then treats `<Heading as="h2">` as a raw `<h2>`. This rule only looks at the tag name.
 */
const rule: Rule = {
    meta: {
        type: "suggestion",
        docs: {
            description: "Forbid raw heading elements in favour of Compound's `<Heading>` component.",
        },
        messages: {
            rawHeading: "Use Compound's <Heading> instead of a raw <{{element}}>.",
        },
        schema: [],
    },
    create(context) {
        return {
            JSXOpeningElement(node) {
                if (node.name.type !== "JSXIdentifier" || !HEADINGS.has(node.name.name)) return;
                context.report({ node, messageId: "rawHeading", data: { element: node.name.name } });
            },
        };
    },
};

export default rule;
