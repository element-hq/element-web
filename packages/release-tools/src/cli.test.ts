/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ReleaseClient } from "nx/release";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { draftRelease, main } from "./cli.ts";
import { ReleaseNotesRenderer } from "./ReleaseNotesRenderer.ts";
import { listAppPlansAt } from "./versionPlans.ts";

const { releaseVersion, releaseChangelog } = vi.hoisted(() => ({
    releaseVersion: vi.fn(),
    releaseChangelog: vi.fn(),
}));

vi.mock("nx/release", () => ({
    ReleaseClient: vi.fn(function () {
        return { releaseVersion, releaseChangelog };
    }),
}));

vi.mock("./versionPlans.ts", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./versionPlans.ts")>()),
    listAppPlansAt: vi.fn(),
}));

describe("cli", () => {
    /** A workspace root with a version plans directory. */
    let root: string;
    let out: string[];
    const print = (line: string): void => void out.push(line);

    function writePlan(fileName: string, frontMatter: string): void {
        writeFileSync(path.join(root, ".nx/version-plans", fileName), `---\n${frontMatter}\n---\n\nFix\n`);
    }

    beforeEach(() => {
        root = mkdtempSync(path.join(tmpdir(), "release-tools-"));
        mkdirSync(path.join(root, ".nx/version-plans"), { recursive: true });
        writePlan("valid.md", "element-apps: fix");
        out = [];
        releaseVersion.mockResolvedValue({
            projectsVersionData: {
                "element-web": { newVersion: "1.12.38-rc.0" },
                "element-desktop": { newVersion: "1.12.38-rc.0" },
            },
        });
        releaseChangelog.mockResolvedValue({
            projectChangelogs: {
                "element-web": { contents: "## 🐛 Bug Fixes\n\n* Fix." },
                "element-desktop": { contents: "## 🐛 Bug Fixes\n\n* Fix." },
            },
        });
    });

    afterEach(() => {
        rmSync(root, { recursive: true, force: true });
        vi.clearAllMocks();
    });

    describe("draftRelease", () => {
        it("asks nx for the next release candidate and its notes without changing anything", async () => {
            expect(await draftRelease(root)).toEqual({ tag: "v1.12.38-rc.0", notes: "## 🐛 Bug Fixes\n\n* Fix." });

            const onlyTheApps = {
                groups: ["element-apps"],
                dryRun: true,
                gitCommit: false,
                gitTag: false,
                stageChanges: false,
            };
            expect(releaseVersion).toHaveBeenCalledWith({ specifier: "prerelease", preid: "rc", ...onlyTheApps });
            expect(releaseChangelog).toHaveBeenCalledWith({
                version: "1.12.38-rc.0",
                deleteVersionPlans: false,
                forceChangelogGeneration: true,
                ...onlyTheApps,
            });
        });

        it("has nx work from our tags and render the apps' release group with our renderer", async () => {
            await draftRelease(root);

            expect(ReleaseClient).toHaveBeenCalledWith({
                groups: {
                    "element-apps": {
                        releaseTag: { pattern: "v{version}", checkAllBranchesWhen: true },
                        version: { currentVersionResolver: "git-tag" },
                        changelog: { file: false, createRelease: false, renderer: ReleaseNotesRenderer },
                    },
                },
                changelog: { workspaceChangelog: false },
            });
        });

        it("has empty notes when nx made no changelog", async () => {
            releaseChangelog.mockResolvedValue({});
            expect(await draftRelease(root)).toEqual({ tag: "v1.12.38-rc.0", notes: "" });
        });

        it("fails when nx has no version", async () => {
            releaseVersion.mockResolvedValue({ projectsVersionData: {} });
            await expect(draftRelease(root)).rejects.toThrow("nx could not work out the next version");
            expect(releaseChangelog).not.toHaveBeenCalled();
        });

        it("fails before asking nx when a plan names several projects", async () => {
            writePlan("several.md", "element-web: fix\nelement-desktop: fix");
            await expect(draftRelease(root)).rejects.toThrow(
                "Version plan several.md names element-web, element-desktop",
            );
            expect(releaseVersion).not.toHaveBeenCalled();
        });

        it("defaults to the workspace this script is in", async () => {
            // Whatever plans the repository has at the moment must be valid
            expect(await draftRelease()).toMatchObject({ tag: "v1.12.38-rc.0" });
        });
    });

    describe("main check", () => {
        it("passes when every plan names one project", async () => {
            expect(await main(["check"], print, root)).toBe(0);
            expect(out).toEqual([]);
        });

        it("fails and says why when a plan doesn't", async () => {
            writePlan("several.md", "element-web: fix\nelement-desktop: fix");

            expect(await main(["check"], print, root)).toBe(1);
            expect(out).toEqual([
                expect.stringContaining("Version plan several.md names element-web, element-desktop"),
            ]);
        });
    });

    describe("main released", () => {
        it("lists the app plans at a ref", async () => {
            vi.mocked(listAppPlansAt).mockResolvedValue([".nx/version-plans/a.md", ".nx/version-plans/b c.md"]);

            expect(await main(["released", "v1.12.37"], print, root)).toBe(0);
            expect(listAppPlansAt).toHaveBeenCalledWith("v1.12.37", root);
            expect(out).toEqual([".nx/version-plans/a.md", ".nx/version-plans/b c.md"]);
        });
    });

    describe("main draft", () => {
        it("prints the tag, then the notes", async () => {
            expect(await main(["draft"], print, root)).toBe(0);
            expect(out).toEqual(["v1.12.38-rc.0", "\n## 🐛 Bug Fixes\n\n* Fix."]);
        });

        it("prints only the tag when there are no notes", async () => {
            releaseChangelog.mockResolvedValue({ projectChangelogs: { "element-web": { contents: "" } } });

            expect(await main(["draft"], print, root)).toBe(0);
            expect(out).toEqual(["v1.12.38-rc.0"]);
        });

        it("writes the notes to a file when given one", async () => {
            const notesFile = path.join(root, "notes.md");

            expect(await main(["draft", notesFile], print, root)).toBe(0);
            expect(out).toEqual(["v1.12.38-rc.0"]);
            expect(readFileSync(notesFile, "utf8")).toBe("## 🐛 Bug Fixes\n\n* Fix.");
        });
    });

    it.each([[[]], [["--help"]], [["check", "extra"]], [["released"]], [["draft", "notes.md", "extra"]]])(
        "prints the usage for %j",
        async (args) => {
            expect(await main(args, print, root)).toBe(2);
            expect(out).toEqual([expect.stringContaining("Usage: node packages/release-tools/src/cli.ts")]);
            expect(releaseVersion).not.toHaveBeenCalled();
        },
    );
});
