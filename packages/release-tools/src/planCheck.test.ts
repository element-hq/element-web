/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkPlans, type PlanCheckRunner } from "./planCheck.ts";
import { TempRepo } from "./test/TempRepo.ts";
import { PLANS_DIR } from "./versionPlans.ts";

describe("checkPlans", () => {
    let repo: TempRepo;
    let base: string;

    beforeEach(() => {
        repo = new TempRepo();
        // A plan already waiting to be released on develop
        base = repo.addPlan("pending.md", "element-apps: feat", "Pending", "Pending (#1)");
        repo.git("switch", "-q", "-c", "pr");
    });

    afterEach(() => {
        repo.remove();
    });

    const plans = () => readdirSync(path.join(repo.dir, PLANS_DIR)).sort();

    it("hides plans that existed before the pull request while nx runs", () => {
        repo.write("apps/desktop/src/index.ts", "export {};\n");
        repo.addPlan("mine.md", "element-desktop: fix", "Mine", "Desktop fix");
        const head = repo.git("rev-parse", "HEAD");

        let visible: string[] = [];
        const run = vi.fn<PlanCheckRunner>(() => {
            visible = plans();
            return 0;
        });

        expect(checkPlans({ base: "develop", head, cwd: repo.dir, run })).toBe(0);
        expect(run).toHaveBeenCalledWith(base, head, repo.dir);
        expect(visible).toEqual(["mine.md"]);
        expect(plans()).toEqual(["mine.md", "pending.md"]);
    });

    it("measures from the merge base, so plans merged to develop since don't count", () => {
        repo.git("switch", "-q", "develop");
        repo.addPlan("later.md", "element-apps: fix", "Later", "Later (#2)");
        repo.git("switch", "-q", "pr");
        repo.git("merge", "-q", "--no-edit", "develop");

        let visible: string[] = [];
        const run = (): number => {
            visible = plans();
            return 1;
        };
        checkPlans({ base: "develop", head: "HEAD", cwd: repo.dir, run });
        expect(visible).toEqual([]);
    });

    it("returns the nx exit code and restores the plans even if nx throws", () => {
        expect(checkPlans({ base: "develop", head: "HEAD", cwd: repo.dir, run: () => 1 })).toBe(1);
        expect(() =>
            checkPlans({
                base: "develop",
                head: "HEAD",
                cwd: repo.dir,
                run: () => {
                    throw new Error("nx crashed");
                },
            }),
        ).toThrow("nx crashed");
        expect(plans()).toEqual(["pending.md"]);
    });
});
