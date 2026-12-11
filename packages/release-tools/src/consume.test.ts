/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { consumePlans } from "./consume.ts";
import { TempRepo } from "./test/TempRepo.ts";
import { PLANS_DIR } from "./versionPlans.ts";

describe("consumePlans", () => {
    let repo: TempRepo;

    beforeEach(() => {
        repo = new TempRepo();
    });

    afterEach(() => {
        repo.remove();
    });

    const plans = () => readdirSync(path.join(repo.dir, PLANS_DIR)).sort();

    it("removes the app plans that were in the release, keeping later and non-app plans", () => {
        repo.addPlan("released.md", "element-apps: feat", "Released", "Released (#1)");
        repo.addPlan("package.md", '"@element-hq/web-shared-components": minor', "Package", "Package (#2)");
        repo.git("tag", "v1.0.0");
        repo.addPlan("later.md", "element-apps: fix", "Later", "Later (#3)");

        expect(consumePlans("v1.0.0", repo.dir)).toEqual(["released.md"]);
        expect(plans()).toEqual(["later.md", "package.md"]);
    });

    it("works on another branch, skipping plans that branch doesn't have", () => {
        repo.git("switch", "-q", "-c", "staging");
        repo.addPlan("released.md", "element-apps: feat", "Released", "Released (#1)");
        repo.addPlan("staging-only.md", "element-apps: fix", "Direct to staging", "Direct (#2)");
        repo.git("tag", "v1.0.0");
        repo.git("switch", "-q", "develop");
        repo.git("checkout", "staging", "--", `${PLANS_DIR}/released.md`);
        repo.commit("Same plan on develop (#1)");

        expect(consumePlans("v1.0.0", repo.dir)).toEqual(["released.md"]);
    });

    it("removes a plan that was reworded on staging before it was released", () => {
        repo.git("switch", "-q", "-c", "staging");
        repo.addPlan("reworded.md", "element-apps: fix", "Reworded on staging", "Fix (#1)");
        repo.git("tag", "v1.0.0");
        repo.git("switch", "-q", "develop");
        repo.addPlan("reworded.md", "element-apps: fix", "Original wording", "Fix (#1)");

        expect(consumePlans("v1.0.0", repo.dir)).toEqual(["reworded.md"]);
    });

    it("does nothing for a release from before version plans", () => {
        repo.git("tag", "v1.0.0");
        expect(consumePlans("v1.0.0", repo.dir)).toEqual([]);
    });
});
