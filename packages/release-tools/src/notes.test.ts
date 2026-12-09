/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { type Attributor } from "./attribution.ts";
import { buildEntries, categorise, renderNotes, type NoteEntry } from "./notes.ts";
import { parseVersionPlan } from "./versionPlans.ts";

const plan = (frontMatter: string, body = "Text") => parseVersionPlan("a.md", `---\n${frontMatter}\n---\n${body}`);

describe("categorise", () => {
    it.each([
        ["feat", "feature"],
        ["minor", "feature"],
        ["fix", "fix"],
        ["patch", "fix"],
        ["feat!", "breaking"],
        ["fix!", "breaking"],
        ["major", "breaking"],
    ])("puts %s under %s", (bump, category) => {
        expect(categorise(plan(`element-apps: ${bump}`)).category).toBe(category);
    });

    it("uses Security and Deprecation prefixes, removing them from the text", () => {
        expect(categorise(plan("element-apps: fix", "Security: Fix GHSA-1234"))).toEqual({
            category: "security",
            text: "Fix GHSA-1234",
        });
        expect(categorise(plan("element-apps: feat", "deprecation: Remove the old thing"))).toEqual({
            category: "deprecation",
            text: "Remove the old thing",
        });
    });

    it("rejects unknown bumps", () => {
        expect(() => categorise(plan("element-apps: sometimes"))).toThrow('unknown bump "sometimes"');
    });
});

describe("buildEntries", () => {
    it("combines the category, scope and attribution of each plan", async () => {
        const attributor = { attribute: async () => ({ pr: 5, login: "alice" }) } as unknown as Attributor;
        expect(await buildEntries([plan("element-desktop: feat", "New thing")], attributor)).toEqual([
            { category: "feature", text: "New thing", scope: "desktop", attribution: { pr: 5, login: "alice" } },
        ]);
    });
});

describe("renderNotes", () => {
    const entry = (overrides: Partial<NoteEntry>): NoteEntry => ({
        category: "fix",
        scope: "both",
        text: "Text",
        attribution: {},
        ...overrides,
    });

    it("renders sections in order, with single-app prefixes", () => {
        const notes = renderNotes(
            [
                entry({ text: "Older fix", attribution: { pr: 10, login: "alice" } }),
                entry({ scope: "desktop", text: "Fix tray icon.", attribution: { pr: 30, login: "bob" } }),
                entry({ text: "Newer fix", attribution: { pr: 20, name: "Carol Smith" } }),
                entry({ scope: "web", text: "Fix config", attribution: { pr: 15 } }),
                entry({ category: "feature", text: "New feature\n\nWith more detail", attribution: { pr: 40 } }),
                entry({ category: "security", text: "Fix GHSA-1234" }),
            ],
            "https://github.com/owner/repo",
        );

        expect(notes).toBe(
            [
                "## 🔒 Security",
                "",
                "* Fix GHSA-1234.",
                "",
                "## ✨ Features",
                "",
                "* New feature ([#40](https://github.com/owner/repo/pull/40)).",
                "",
                "  With more detail",
                "",
                "## 🐛 Bug Fixes",
                "",
                "* Newer fix ([#20](https://github.com/owner/repo/pull/20)). Contributed by Carol Smith.",
                "* Older fix ([#10](https://github.com/owner/repo/pull/10)). Contributed by @alice.",
                "* **Web:** Fix config ([#15](https://github.com/owner/repo/pull/15)).",
                "* **Desktop:** Fix tray icon ([#30](https://github.com/owner/repo/pull/30)). Contributed by @bob.",
            ].join("\n"),
        );
    });

    it("renders nothing when there are no changes", () => {
        expect(renderNotes([], "url")).toBe("");
    });
});
