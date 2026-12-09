/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { existsSync, rmSync } from "node:fs";
import path from "node:path";

import { isAppPlan, PLANS_DIR, readVersionPlansAt } from "./versionPlans.ts";

/**
 * Tidy develop after a release: remove the app plans the release shipped from the working tree.
 *
 * The plans are read from the release tag, so exactly what was released is removed even if the branch has moved
 * on. Plans that are not in the working tree are skipped. A plan reworded on staging is removed too: the cut
 * (release_prepare.yml) gives staging develop's plans, so this can't conflict.
 *
 * @returns the file names that were removed.
 */
export function consumePlans(tag: string, cwd: string): string[] {
    const removed: string[] = [];
    for (const plan of readVersionPlansAt(tag, cwd)) {
        if (!isAppPlan(plan)) continue;
        const file = path.join(cwd, PLANS_DIR, plan.fileName);
        if (!existsSync(file)) continue;
        rmSync(file);
        removed.push(plan.fileName);
    }
    return removed;
}
