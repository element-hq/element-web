/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { simpleGit, type SimpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { findInvalidVersionPlans, listAppPlansAt } from "./versionPlans.ts";

let root: string;

function write(fileName: string, content: string): void {
    mkdirSync(path.join(root, ".nx/version-plans"), { recursive: true });
    writeFileSync(path.join(root, ".nx/version-plans", fileName), content);
}

beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "release-tools-"));
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

describe("findInvalidVersionPlans", () => {
    it("finds nothing when there is no version plans directory", () => {
        expect(findInvalidVersionPlans(root)).toEqual([]);
    });

    it("accepts plans that name one project or release group", () => {
        write("group.md", "---\nelement-apps: fix\n---\n\nFix both\n");
        write("project.md", '---\n# A comment\n"@element-hq/web-shared-components": minor\n---\n\nAdd a component\n');
        write("windows.md", "---\r\nelement-desktop: feat\r\n---\r\n\r\nAdd a tray icon\r\n");
        write("flow.md", "---\n{ element-web: fix }\n---\n\nFix web\n");
        // nx reports a plan without text; it isn't ours to check
        write("no text.md", "---\nelement-web: fix\n---");

        expect(findInvalidVersionPlans(root)).toEqual([]);
    });

    it("rejects a plan that names several, however it is written", () => {
        write("b.md", "---\nelement-web: fix\nelement-desktop: fix\n---\n\nFix both\n");
        write("a.md", '---\n{ element-apps: fix, "@element-hq/web-shared-components": minor }\n---\n\nFix\n');

        expect(findInvalidVersionPlans(root)).toEqual([
            expect.stringMatching(/^Version plan a\.md names element-apps, @element-hq\/web-shared-components: each/),
            expect.stringMatching(/^Version plan b\.md names element-web, element-desktop: each version plan must/),
        ]);
    });

    it("rejects files that aren't version plans", () => {
        write(".gitkeep", "");
        write("README.md", "Version plans live here\n");
        write("empty.md", "---\n# nothing yet\n---\n\nFix\n");
        write("list.md", "---\n- element-web\n---\n\nFix\n");
        write("scalar.md", "---\nelement-web\n---\n\nFix\n");
        write("broken.md", "---\nelement-web: [fix\n---\n\nFix\n");

        const problems = findInvalidVersionPlans(root);
        expect(problems).toHaveLength(6);
        expect(problems[0]).toContain("Version plan .gitkeep has no front matter");
        expect(problems[1]).toContain("Version plan README.md has no front matter");
        expect(problems[2]).toContain("Version plan broken.md ");
        expect(problems[3]).toContain("Version plan empty.md doesn't name a project");
        expect(problems[4]).toContain("Version plan list.md has front matter that isn't a mapping");
        expect(problems[5]).toContain("Version plan scalar.md has front matter that isn't a mapping");
    });
});

describe("listAppPlansAt", () => {
    let git: SimpleGit;

    async function commit(): Promise<void> {
        await git.add("-A");
        await git.commit("Commit", undefined, { "--allow-empty": null });
    }

    beforeEach(async () => {
        // Keep the developer's git configuration (signing, hooks) out of the test
        const config = {
            "commit.gpgsign": "false",
            "tag.gpgsign": "false",
            "core.hooksPath": "/dev/null",
            "user.name": "Test",
            "user.email": "test@example.org",
        };
        git = simpleGit({
            baseDir: root,
            config: Object.entries(config).map(([key, value]) => `${key}=${value}`),
            // simple-git only passes keys it considers safe unless they are allowed
            allowConfig: Object.keys(config),
            strict: true,
        });
        await git.init(["-b", "develop"]);
    });

    it("lists the plans for the apps and their release group, leaving out everything else", async () => {
        write("group.md", "---\nelement-apps: fix\n---\n\nFix both\n");
        write("web plan.md", "---\nelement-web: feat\n---\n\nAdd to web\n");
        write("desktop.md", '---\n"element-desktop": fix\n---\n\nFix desktop\n');
        write("package.md", '---\n"@element-hq/web-shared-components": minor\n---\n\nAdd a component\n');
        write("module.md", "---\nbanner: fix\n---\n\nFix the banner\n");
        write("several.md", "---\nelement-web: fix\nbanner: fix\n---\n\nNot valid\n");
        write("README.md", "Not a plan\n");
        await commit();

        expect(await listAppPlansAt("HEAD", root)).toEqual([
            ".nx/version-plans/desktop.md",
            ".nx/version-plans/group.md",
            ".nx/version-plans/web plan.md",
        ]);
    });

    it("reads the plans as they were at the ref, not as they are now", async () => {
        write("released.md", "---\nelement-apps: fix\n---\n\nFix\n");
        write("was a package.md", '---\n"@element-hq/web-shared-components": minor\n---\n\nAdd\n');
        await commit();
        await git.addTag("v1.0.0");
        write("later.md", "---\nelement-apps: feat\n---\n\nAdd\n");
        write("was a package.md", "---\nelement-web: fix\n---\n\nRetargeted\n");
        rmSync(path.join(root, ".nx/version-plans/released.md"));
        await commit();

        expect(await listAppPlansAt("v1.0.0", root)).toEqual([".nx/version-plans/released.md"]);
    });

    it("lists nothing when the ref has no version plans", async () => {
        await commit();
        expect(await listAppPlansAt("HEAD", root)).toEqual([]);
    });

    it("fails for a ref that doesn't exist", async () => {
        await commit();
        await expect(listAppPlansAt("v9.9.9", root)).rejects.toThrow();
    });
});
