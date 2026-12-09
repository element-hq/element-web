/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { main, type CliContext } from "./cli.ts";
import { TempRepo } from "./test/TempRepo.ts";

describe("cli", () => {
    let repo: TempRepo;
    let err: string[];
    let context: CliContext;

    beforeEach(() => {
        repo = new TempRepo();
        err = [];
        context = {
            cwd: repo.dir,
            stderr: (text) => err.push(text),
        };
    });

    afterEach(() => {
        repo.remove();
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

    it.each([[[]], [["unknown"]], [["check", "--base", "HEAD"]]])("prints usage for %j", async (argv) => {
        expect(await main(argv, context)).toBe(2);
        expect(err[0]).toContain("Usage:");
    });
});
