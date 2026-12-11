/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { git, listFilesAt } from "./git.ts";
import { PLANS_DIR } from "./versionPlans.ts";

/** Runs `nx release plan:check` between two commits, returning its exit code. */
export type PlanCheckRunner = (base: string, head: string, cwd: string) => number;

const runNxPlanCheck: PlanCheckRunner = (base, head, cwd) => {
    const result = spawnSync("pnpm", ["exec", "nx", "release", "plan:check", `--base=${base}`, `--head=${head}`], {
        cwd,
        stdio: "inherit",
    });
    return result.status ?? 1;
};

/** Options for {@link checkPlans}. */
export interface CheckPlansOptions {
    /** The pull request's base commit. */
    base: string;
    /** The pull request's head commit. */
    head: string;
    /** Repository root, checked out at `head`. */
    cwd: string;
    /** Injected for tests. */
    run?: PlanCheckRunner;
}

/**
 * Check that every release project a pull request touches has a version plan added by that pull request.
 *
 * `nx release plan:check` on its own accepts any pending plan on the branch, so once one plan for the `element-apps`
 * group is waiting to be released every later pull request would pass. To stop that, the plans that already
 * exist at the merge base are moved aside while nx runs. `nx release changelog` can already restrict itself to
 * plans added between two commits (`--resolveVersionPlans using-from-and-to`); if `plan:check` gains the same
 * option, this workaround can go.
 *
 * @returns the exit code from nx: 0 if every touched project has a plan.
 */
export function checkPlans({ base, head, cwd, run = runNxPlanCheck }: CheckPlansOptions): number {
    const mergeBase = git(["merge-base", base, head], cwd);
    const existing = new Set(listFilesAt(mergeBase, PLANS_DIR, cwd));
    const dir = path.join(cwd, PLANS_DIR);
    const hidden = existsSync(dir) ? readdirSync(dir).filter((fileName) => existing.has(fileName)) : [];

    // Copy rather than rename: the temporary directory may be on another filesystem
    const stash = mkdtempSync(path.join(tmpdir(), "version-plans-"));
    for (const fileName of hidden) {
        cpSync(path.join(dir, fileName), path.join(stash, fileName));
        rmSync(path.join(dir, fileName));
    }
    try {
        return run(mergeBase, head, cwd);
    } finally {
        for (const fileName of hidden) cpSync(path.join(stash, fileName), path.join(dir, fileName));
        rmSync(stash, { recursive: true, force: true });
    }
}
