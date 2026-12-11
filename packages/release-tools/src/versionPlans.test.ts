/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { TempRepo } from "./test/TempRepo.ts";
import {
    findInvalidVersionPlans,
    isAppPlan,
    parseVersionPlan,
    planScope,
    readVersionPlans,
    readVersionPlansAt,
} from "./versionPlans.ts";

describe("parseVersionPlan", () => {
    it("reads the target, bump and body", () => {
        const plan = parseVersionPlan("a.md", "---\nelement-apps: feat\n---\n\nSome text\n\nMore text\n");
        expect(plan).toEqual({
            fileName: "a.md",
            path: ".nx/version-plans/a.md",
            target: "element-apps",
            bump: "feat",
            body: "Some text\n\nMore text",
        });
    });

    it("reads a quoted package name", () => {
        expect(parseVersionPlan("a.md", '---\n"@element-hq/web-shared-components": minor\n---\nText').target).toBe(
            "@element-hq/web-shared-components",
        );
    });

    it("rejects plans naming more than one project", () => {
        expect(() =>
            parseVersionPlan("a.md", '---\nelement-apps: feat\n"@element-hq/web-shared-components": minor\n---\nText'),
        ).toThrow(
            "a.md names element-apps, @element-hq/web-shared-components: each version plan must name exactly one",
        );
        expect(() => parseVersionPlan("a.md", "---\nelement-web: fix\nelement-desktop: fix\n---\nText")).toThrow(
            "Use one file per project, and `element-apps` for a change to both",
        );
    });

    it("rejects plans naming no project", () => {
        expect(() => parseVersionPlan("a.md", "---\n# nothing here\n---\nText")).toThrow("a.md doesn't name a project");
    });

    it("rejects files without front matter", () => {
        expect(() => parseVersionPlan("README.md", "# Version plans")).toThrow("has no front matter");
    });

    it("rejects front matter that isn't a mapping of strings", () => {
        expect(() => parseVersionPlan("a.md", "---\n- apps\n---\nText")).toThrow("must be a mapping");
        expect(() => parseVersionPlan("a.md", "---\nelement-apps: 1\n---\nText")).toThrow("non-string bump");
    });
});

describe("plan helpers", () => {
    const plan = (frontMatter: string) => parseVersionPlan("a.md", `---\n${frontMatter}\n---\nText`);

    it("recognises app plans", () => {
        expect(isAppPlan(plan("element-desktop: feat"))).toBe(true);
        expect(isAppPlan(plan("other: fix"))).toBe(false);
        // Not inherited object properties
        expect(isAppPlan(plan("toString: fix"))).toBe(false);
    });

    it.each([
        ["element-apps: fix", "both"],
        ["element-web: fix", "web"],
        ["element-desktop: fix", "desktop"],
    ])("scopes %j to %s", (frontMatter, scope) => {
        expect(planScope(plan(frontMatter))).toBe(scope);
    });

    it("has no scope for other plans", () => {
        expect(() => planScope(plan("other: fix"))).toThrow("is not for the apps");
    });
});

describe("reading plans", () => {
    let repo: TempRepo;

    beforeEach(() => {
        repo = new TempRepo();
    });

    afterEach(() => {
        repo.remove();
    });

    it("returns nothing when there is no plans directory", () => {
        expect(readVersionPlans(repo.dir)).toEqual([]);
        expect(readVersionPlansAt("HEAD", repo.dir)).toEqual([]);
    });

    it("reads plans from the working tree and from a ref", () => {
        repo.addPlan("b.md", "element-apps: fix", "Second", "Second (#2)");
        repo.addPlan("a.md", "element-web: feat", "First", "First (#1)");
        repo.git("tag", "v1.0.0");
        repo.write(".nx/version-plans/c.md", "---\nelement-apps: fix\n---\nUncommitted");

        expect(readVersionPlans(repo.dir).map((p) => p.fileName)).toEqual(["a.md", "b.md", "c.md"]);
        expect(readVersionPlansAt("v1.0.0", repo.dir).map((p) => p.body)).toEqual(["First", "Second"]);
    });

    it("reports every invalid plan, and refuses to read them", () => {
        repo.write(".nx/version-plans/good.md", "---\nelement-apps: fix\n---\nGood");
        repo.write(".nx/version-plans/mixed.md", "---\nelement-apps: fix\nother: fix\n---\nMixed");
        repo.write(".nx/version-plans/README.md", "# Version plans");

        expect(findInvalidVersionPlans(repo.dir)).toEqual([
            "Version plan README.md has no front matter",
            expect.stringContaining("Version plan mixed.md names element-apps, other"),
        ]);
        expect(() => readVersionPlans(repo.dir)).toThrow("README.md has no front matter");
    });
});
