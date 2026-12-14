/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { execFile } from "node:child_process";
import { type ChangelogChange } from "nx/release/changelog-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type ReleaseNotesRenderer as Renderer } from "./ReleaseNotesRenderer.ts";

vi.mock("node:child_process", () => ({ execFile: vi.fn() }));

/** Loaded afresh for each test, as it remembers the pull request authors it has looked up. */
let ReleaseNotesRenderer: typeof Renderer;

type RendererConfig = ConstructorParameters<typeof Renderer>[0];
type RemoteReleaseClient = RendererConfig["remoteReleaseClient"];

/** The parts of nx's GitHub client the renderer uses. */
function fakeRemoteReleaseClient(slug: string | null = "owner/repo"): RemoteReleaseClient {
    return {
        getRemoteRepoData: () => (slug ? { hostname: "github.com", slug, apiBaseUrl: "" } : null),
        formatReferences: ([{ value }]) => ` ([${value}](https://github.com/${slug}/pull/${value.slice(1)}))`,
    } as Partial<RemoteReleaseClient> as RemoteReleaseClient;
}

/** The subjects of the commits made by {@link change}, by hash, for the fake `git log`. */
let subjects: Record<string, string>;

/**
 * A change as nx makes it from a version plan.
 * @param description - the plan's text.
 * @param subject - the subject of the commit that added the plan; omit for a plan that was never committed.
 * @param overrides - anything else to set, e.g. the `scope` for a plan that names one app.
 */
function change(description: string, subject?: string, overrides: Partial<ChangelogChange> = {}): ChangelogChange {
    const hash = `abc${Object.keys(subjects).length}`;
    if (subject !== undefined) subjects[hash] = subject;
    return {
        type: "fix",
        scope: "",
        // nx leaves the blank line that follows the front matter in place
        description: `\n${description}\n`,
        body: "",
        isBreaking: false,
        affectedProjects: "*",
        authors: subject === undefined ? undefined : [{ name: "Alice", email: "alice@example.org" }],
        // nx also lists every pull request it finds in the subject, which the renderer doesn't go by
        githubReferences: subject === undefined ? [] : [{ type: "hash", value: hash }],
        ...overrides,
    };
}

function render(
    changes: ChangelogChange[],
    remoteReleaseClient = fakeRemoteReleaseClient(),
    project: string | null = "element-web",
): Promise<string> {
    const renderer = new ReleaseNotesRenderer({
        changes,
        changelogEntryVersion: "1.12.38-rc.0",
        project,
        entryWhenNoChanges: false,
        isVersionPlans: true,
        changelogRenderOptions: {},
        conventionalCommitsConfig: { useCommitScope: true, types: {} },
        remoteReleaseClient,
    });
    return renderer.render();
}

/**
 * Answer the commands the renderer runs: `git log` for a commit's subject, and `gh api repos/owner/repo/pulls/<n>`
 * with the login and branch given for that pull request (`"login"` or `"login branch"`), failing if there is none.
 */
function mockPullRequests(pullRequests: Record<number, string>): void {
    type Callback = (error: Error | null, stdout: string) => void;
    // execFile has many overloads; this is the one the renderer calls
    const implementation = (file: string, args: string[], callback: Callback): void => {
        if (file === "git") return callback(null, `${subjects[args.at(-1)!]}\n`);
        const found = pullRequests[Number(args[1].split("/").pop())];
        const [login, branch = "some-branch"] = found?.split(" ") ?? [];
        callback(found ? null : new Error("gh: Not Found (HTTP 404)"), found ? `${login} ${branch}\n` : "");
    };
    vi.mocked(execFile).mockImplementation(implementation as unknown as typeof execFile);
}

/** The `gh` calls made, as the pull request numbers looked up. */
function lookedUp(): number[] {
    const calls = vi.mocked(execFile).mock.calls.filter(([file]) => file === "gh");
    return calls.map(([, args]) => Number((args as string[])[1].split("/").pop()));
}

describe("ReleaseNotesRenderer", () => {
    beforeEach(async () => {
        vi.resetModules();
        subjects = {};
        ({ ReleaseNotesRenderer } = await import("./ReleaseNotesRenderer.ts"));
        mockPullRequests({});
    });

    afterEach(() => {
        vi.resetAllMocks();
    });

    it("renders nothing when there are no changes", async () => {
        expect(await render([])).toBe("");
    });

    it("puts changes in sections by prefix and bump, in a fixed order", async () => {
        const notes = await render([
            change("Fix a bug"),
            change("Add a feature", undefined, { type: "feat" }),
            change("Remove a feature", undefined, { type: "feat", isBreaking: true }),
            change("Deprecation: Deprecate a feature", undefined, { type: "feat" }),
            // The prefix wins over the bump, whatever its case
            change("security:Fix a vulnerability", undefined, { type: "feat", isBreaking: true }),
        ]);

        expect(notes).toBe(
            [
                "## 🔒 Security\n\n* Fix a vulnerability.",
                "## 🚨 BREAKING CHANGES\n\n* Remove a feature.",
                "## 🦖 Deprecations\n\n* Deprecate a feature.",
                "## ✨ Features\n\n* Add a feature.",
                "## 🐛 Bug Fixes\n\n* Fix a bug.",
            ].join("\n\n"),
        );
    });

    it("marks changes to one app and lists them after changes to both, newest pull request first", async () => {
        const notes = await render([
            change("Desktop old", "Desktop old (#1)", { scope: "element-desktop" }),
            change("Web", "Web (#9)", { scope: "element-web" }),
            change("Both old", "Both old (#2)"),
            change("Desktop new", "Desktop new (#8)", { scope: "element-desktop" }),
            change("Both new", "Both new (#7)"),
            change("B uncommitted"),
            change("A uncommitted"),
        ]);

        expect(notes.split("\n").slice(2)).toEqual([
            "* Both new ([#7](https://github.com/owner/repo/pull/7)). Contributed by Alice.",
            "* Both old ([#2](https://github.com/owner/repo/pull/2)). Contributed by Alice.",
            "* A uncommitted.",
            "* B uncommitted.",
            "* **Web:** Web ([#9](https://github.com/owner/repo/pull/9)). Contributed by Alice.",
            "* **Desktop:** Desktop new ([#8](https://github.com/owner/repo/pull/8)). Contributed by Alice.",
            "* **Desktop:** Desktop old ([#1](https://github.com/owner/repo/pull/1)). Contributed by Alice.",
        ]);
    });

    it("renders the whole release group's changes, whichever project nx asks about", async () => {
        const changes = [
            change("Both", "Both (#1)"),
            change("Web", "Web (#2)", { scope: "element-web", affectedProjects: ["element-web"] }),
            change("Desktop", "Desktop (#3)", { scope: "element-desktop", affectedProjects: ["element-desktop"] }),
        ];

        const notes = await render(changes, undefined, "element-web");
        expect(notes).toContain("* **Desktop:** Desktop");
        expect(await render(changes, undefined, "element-desktop")).toBe(notes);
        expect(await render(changes, undefined, null)).toBe(notes);
    });

    it("keeps further lines in the list item and drops a full stop before the link", async () => {
        const notes = await render([change("Fix config.json handling.\n\nSee the docs:\n- one\n- two", "Fix (#5)")]);

        expect(notes.split("\n").slice(2)).toEqual([
            "* Fix config.json handling ([#5](https://github.com/owner/repo/pull/5)). Contributed by Alice.",
            "",
            "  See the docs:",
            "  - one",
            "  - two",
        ]);
    });

    it("credits the pull request's author by login", async () => {
        mockPullRequests({ 5: "alice-gh" });

        expect(await render([change("Fix", "Fix (#5)")])).toContain("pull/5)). Contributed by @alice-gh.");
        expect(execFile).toHaveBeenCalledWith(
            "gh",
            ["api", "repos/owner/repo/pulls/5", "--jq", '.user.login + " " + .head.ref'],
            expect.any(Function),
        );
    });

    it("looks up each pull request once, however many times nx renders", async () => {
        mockPullRequests({ 5: "alice-gh" });
        const changes = [
            change("Fix one", "Fix two things (#5)", { scope: "element-web" }),
            change("Fix another", "Fix two things (#5)", { scope: "element-desktop" }),
        ];

        await render(changes, undefined, "element-web");
        expect(await render(changes, undefined, "element-desktop")).toContain("Contributed by @alice-gh.");
        expect(lookedUp()).toEqual([5]);
    });

    it("credits the pull request a backport came from, going by the backport bot's branch", async () => {
        mockPullRequests({ 12: "alice-gh", 13: "RiotRobot backport-12-to-staging" });
        const robot = { authors: [{ name: "ElementRobot", email: "" }] };

        const notes = await render([
            change("Named in the subject", "Fix a thing (#12) (#13)", robot),
            // The bot doesn't always put the original's number in the title
            change("Not named in the subject", "[Backport staging] Fix another thing (#13)", robot),
        ]);
        expect(notes.split("\n").slice(2)).toEqual([
            "* Named in the subject ([#12](https://github.com/owner/repo/pull/12)). Contributed by @alice-gh.",
            "* Not named in the subject ([#12](https://github.com/owner/repo/pull/12)). Contributed by @alice-gh.",
        ]);
    });

    it("links the original of a backport without credit when it can't be looked up", async () => {
        mockPullRequests({ 13: "RiotRobot backport-12-to-staging" });
        const robot = { authors: [{ name: "ElementRobot", email: "" }] };

        expect(await render([change("Fix", "Fix a thing (#12) (#13)", robot)])).toBe(
            "## 🐛 Bug Fixes\n\n* Fix ([#12](https://github.com/owner/repo/pull/12)).",
        );
    });

    it("only goes by the pull request number that ends the subject", async () => {
        mockPullRequests({ 12: "mallory-gh", 14: "bob-gh", 15: "RiotRobot not-a-backport" });

        const notes = await render([
            change("Revert via a pull request", 'Revert "Fix a thing (#12)" (#14)'),
            // git's own subject for a revert, pushed without a pull request
            change("Revert pushed directly", 'Revert "Fix a thing (#12)"'),
            change("Mentioned in passing", "Fix (#12) properly"),
            change("Not GitHub's format", "Fix a thing (fixes #12)"),
            // A bot's pull request whose title names another one isn't a backport of it
            change("Bot with a quoted title", "Update things (#12) (#15)"),
        ]);
        expect(notes.split("\n").slice(2)).toEqual([
            "* Bot with a quoted title ([#15](https://github.com/owner/repo/pull/15)).",
            "* Revert via a pull request ([#14](https://github.com/owner/repo/pull/14)). Contributed by @bob-gh.",
            "* Mentioned in passing. Contributed by Alice.",
            "* Not GitHub's format. Contributed by Alice.",
            "* Revert pushed directly. Contributed by Alice.",
        ]);
        expect(lookedUp().sort()).toEqual([14, 15]);
    });

    it("doesn't take a person's branch name as a backport", async () => {
        // Anyone can name a branch on their fork
        mockPullRequests({ 12: "alice-gh", 16: "mallory-gh backport-12-to-staging" });

        expect(await render([change("Fix", "Fix (#16)")])).toContain("pull/16)). Contributed by @mallory-gh.");
    });

    it("doesn't credit bots", async () => {
        mockPullRequests({ 20: "renovate[bot] renovate/things", 21: "RiotRobot" });
        const notes = await render([
            change("By a bot", "Update things (#20)"),
            // The release bot opens other pull requests than backports
            change("By the backport bot", "Upgrade dependencies (#21)"),
            // Without a login, the commit author's name decides
            change("By the release bot", "Fix (#22)", { authors: [{ name: "RiotRobot", email: "" }] }),
            change("By the backport bot's commit", "Fix (#23)", { authors: [{ name: "ElementRobot", email: "" }] }),
            change("By an app", "Fix (#24)", { authors: [{ name: "dependabot[bot]", email: "" }] }),
        ]);

        expect(notes).not.toContain("Contributed by");
        expect(notes).toContain("* By the backport bot ([#21](https://github.com/owner/repo/pull/21)).");
    });

    it("falls back to the commit author's name when the login can't be looked up", async () => {
        const notes = await render([
            change("With a pull request", "Fix (#5)"),
            // e.g. a security fix pushed straight to staging
            change("Without a pull request", "Fix a vulnerability"),
        ]);

        expect(notes).toContain(
            "* With a pull request ([#5](https://github.com/owner/repo/pull/5)). Contributed by Alice.",
        );
        expect(notes).toContain("* Without a pull request. Contributed by Alice.");
    });

    it("leaves out links and lookups when the repository isn't on GitHub", async () => {
        const notes = await render([change("Fix", "Fix (#5)")], fakeRemoteReleaseClient(null));

        expect(notes).toBe("## 🐛 Bug Fixes\n\n* Fix. Contributed by Alice.");
        expect(lookedUp()).toEqual([]);
    });
});
