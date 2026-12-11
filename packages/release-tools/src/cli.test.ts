/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { main, type CliContext } from "./cli.ts";
import { TempRepo } from "./test/TempRepo.ts";

describe("cli", () => {
    let repo: TempRepo;
    let out: string[];
    let err: string[];
    let context: CliContext;

    beforeEach(() => {
        repo = new TempRepo();
        repo.git("tag", "v1.12.36");
        out = [];
        err = [];
        context = {
            cwd: repo.dir,
            env: {},
            stdout: (text) => out.push(text),
            stderr: (text) => err.push(text),
        };
    });

    afterEach(() => {
        repo.remove();
    });

    it("prints the next version", async () => {
        expect(await main(["version"], context)).toBe(0);
        expect(out).toEqual(["v1.12.37-rc.0"]);
    });

    it("renders the notes for the app plans that weren't in the previous final release", async () => {
        repo.addPlan("old.md", "element-apps: feat", "Released in v1.12.37", "Old (#4)");
        repo.git("tag", "v1.12.37");
        repo.addPlan("a.md", "element-desktop: fix", "Fix tray icon", "Fix tray icon (#5)", "Alice");
        repo.addPlan("b.md", '"@element-hq/web-shared-components": minor', "Not an app change", "Package (#6)");

        const env = { GITHUB_REPOSITORY: "owner/repo" };
        expect(await main(["render", "v1.12.38-rc.0"], { ...context, env })).toBe(0);
        expect(out[0]).toBe(
            [
                "## 🐛 Bug Fixes",
                "",
                "* **Desktop:** Fix tray icon ([#5](https://github.com/owner/repo/pull/5)). Contributed by Alice.",
            ].join("\n"),
        );

        // Re-rendering v1.12.37 itself still includes its own plans
        out = [];
        expect(await main(["render", "v1.12.37"], { ...context, env })).toBe(0);
        expect(out[0]).toContain("Released in v1.12.37");
    });

    it("runs the plan check and explains how to fix a failure", async () => {
        const run = () => 1;
        expect(await main(["check", "--base", "HEAD", "--head", "HEAD"], { ...context, runPlanCheck: run })).toBe(1);
        expect(err.join("\n")).toContain("doesn't add a version plan");

        err = [];
        expect(await main(["check", "--base", "HEAD", "--head", "HEAD"], { ...context, runPlanCheck: () => 0 })).toBe(
            0,
        );
        expect(err).toEqual([]);
    });

    it("rejects plans naming more than one project before running nx", async () => {
        repo.write(".nx/version-plans/mixed.md", "---\nelement-apps: fix\nother: fix\n---\nMixed");
        let ran = false;
        const runPlanCheck = () => {
            ran = true;
            return 0;
        };

        expect(await main(["check", "--base", "HEAD", "--head", "HEAD"], { ...context, runPlanCheck })).toBe(1);
        expect(ran).toBe(false);
        expect(err).toEqual([expect.stringContaining("mixed.md names element-apps, other")]);
    });

    it("consumes the plans in a release", async () => {
        repo.addPlan("a.md", "element-apps: feat", "Feature", "Feature (#5)");
        repo.git("tag", "v1.12.37");

        expect(await main(["consume", "v1.12.37"], context)).toBe(0);
        expect(out).toEqual(["a.md"]);
        expect(existsSync(path.join(repo.dir, ".nx/version-plans/a.md"))).toBe(false);
    });

    it.each([[[]], [["unknown"]], [["render"]], [["check", "--base", "HEAD"]], [["consume"]]])(
        "prints usage for %j",
        async (argv) => {
            expect(await main(argv, context)).toBe(2);
            expect(err[0]).toContain("Usage:");
        },
    );
});
