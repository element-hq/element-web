/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, it } from "vitest";
import { RuleTester } from "oxlint/plugins-dev";

import rule from "./NoRawHeading.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });

tester.run("no-raw-heading", rule, {
    valid: [
        // Compound's polymorphic Heading rendering a heading element
        `const a = <Heading as="h2" size="lg">Title</Heading>;`,
        `const a = <Heading as="h1" weight="semibold" size="md" />;`,
        // Other elements and components
        `const a = <header><Text as="span">Title</Text></header>;`,
        `const a = <Typography.H2>Title</Typography.H2>;`,
    ],
    invalid: [
        {
            code: `const a = <h1>Title</h1>;`,
            errors: [{ messageId: "rawHeading", data: { element: "h1" } }],
        },
        {
            code: `const a = <div><h2 className="title">Title</h2><h6 /></div>;`,
            errors: [
                { messageId: "rawHeading", data: { element: "h2" } },
                { messageId: "rawHeading", data: { element: "h6" } },
            ],
        },
    ],
});
