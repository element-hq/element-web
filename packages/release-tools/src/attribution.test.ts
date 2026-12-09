/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Attributor } from "./attribution.ts";
import { TempRepo } from "./test/TempRepo.ts";
import { readVersionPlans } from "./versionPlans.ts";

describe("Attributor", () => {
    let repo: TempRepo;

    beforeEach(() => {
        repo = new TempRepo();
    });

    afterEach(() => {
        repo.remove();
        vi.restoreAllMocks();
    });

    const attributeOnly = async (attributor: Attributor) => attributor.attribute(readVersionPlans(repo.dir)[0]);

    it("credits the git author of the pull request that added the plan", async () => {
        repo.addPlan("a.md", "element-apps: fix", "Fix", "Fix a thing (#12)", "Alice");
        expect(await attributeOnly(new Attributor({ cwd: repo.dir }))).toEqual({
            pr: 12,
            login: undefined,
            name: "Alice",
        });
    });

    it("looks up the GitHub login when it has a token", async () => {
        repo.addPlan("a.md", "element-apps: fix", "Fix", "Fix a thing (#12)", "Alice");
        const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ user: { login: "alice-gh" } }));
        const attributor = new Attributor({ cwd: repo.dir, repository: "owner/repo", token: "secret", fetch: fetchFn });

        expect(await attributeOnly(attributor)).toEqual({ pr: 12, login: "alice-gh", name: undefined });
        expect(fetchFn).toHaveBeenCalledWith("https://api.github.com/repos/owner/repo/pulls/12", {
            headers: { Authorization: "Bearer secret", Accept: "application/vnd.github+json" },
        });
    });

    it("falls back to the git author when the lookup fails", async () => {
        repo.addPlan("a.md", "element-apps: fix", "Fix", "Fix a thing (#12)", "Alice");
        const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 404 }));
        const attributor = new Attributor({ cwd: repo.dir, repository: "owner/repo", token: "secret", fetch: fetchFn });

        expect(await attributeOnly(attributor)).toEqual({ pr: 12, login: undefined, name: "Alice" });
    });

    it("links the backport pull request for a backport", async () => {
        const original = repo.addPlan("a.md", "element-apps: fix", "Fix", "Fix a thing (#12)", "Alice");
        repo.git("switch", "-q", "-c", "staging", "HEAD~1");
        repo.git("cherry-pick", original);
        // The backport bot opens the backport pull request, so its squash merge is authored by the bot
        repo.git(
            "commit",
            "-q",
            "--amend",
            "--author=RiotRobot <bot@example.org>",
            "-m",
            "[Backport staging] Fix (#13)",
        );

        expect(await attributeOnly(new Attributor({ cwd: repo.dir }))).toEqual({ pr: 13 });
    });

    it("doesn't credit bots", async () => {
        repo.addPlan("a.md", "element-apps: fix", "Fix", "Fix a thing (#12)", "RiotRobot");
        expect(await attributeOnly(new Attributor({ cwd: repo.dir }))).toEqual({ pr: 12 });

        const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ user: { login: "renovate[bot]" } }));
        const attributor = new Attributor({ cwd: repo.dir, repository: "owner/repo", token: "secret", fetch: fetchFn });
        expect(await attributeOnly(attributor)).toEqual({ pr: 12 });
    });

    it("has no pull request for a plan that was never committed", async () => {
        repo.write(".nx/version-plans/a.md", "---\nelement-apps: fix\n---\nFix");
        expect(await attributeOnly(new Attributor({ cwd: repo.dir }))).toEqual({
            pr: undefined,
            login: undefined,
            name: undefined,
        });
    });
});
