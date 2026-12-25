/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Octokit } from "@octokit/rest";
import { type ChangelogChange } from "nx/release/changelog-renderer";
import { simpleGit, type SimpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type ReleaseNotesRenderer as Renderer } from "./ReleaseNotesRenderer.ts";

vi.mock("@octokit/rest", () => ({ Octokit: vi.fn() }));
vi.mock("simple-git", () => ({ simpleGit: vi.fn() }));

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

/** The commits made by {@link change}, by full hash: the pull request that merged each, or null if none did. */
let commits: Record<string, number | null>;

/** Pull requests that contain a commit without having merged it (e.g. on a fork), by the commit's full hash. */
let containing: Record<string, number[]>;

/** The full hash of the commit nx abbreviates as `short`, as the fake repository has it. */
const fullHash = (short: string): string => short.padEnd(40, "0");

/**
 * A change as nx makes it from a version plan.
 * @param description - the plan's text.
 * @param mergedBy - the pull request that merged the commit that added the plan; null for a commit pushed directly;
 *   omit for a plan that was never committed.
 * @param overrides - anything else to set, e.g. the `scope` for a plan that names one app.
 */
function change(
    description: string,
    mergedBy?: number | null,
    overrides: Partial<ChangelogChange> = {},
): ChangelogChange {
    // nx gives the abbreviated hash (git's `%h`)
    const short = (Object.keys(commits).length + 1).toString(16).padStart(7, "0");
    if (mergedBy !== undefined) commits[fullHash(short)] = mergedBy;
    return {
        type: "fix",
        scope: "",
        // nx leaves the blank line that follows the front matter in place
        description: `\n${description}\n`,
        body: "",
        isBreaking: false,
        affectedProjects: "*",
        authors: mergedBy === undefined ? undefined : [{ name: "Alice", email: "alice@example.org" }],
        // nx also lists every pull request it finds in the commit's subject, which the renderer doesn't go by
        githubReferences: mergedBy === undefined ? [] : [{ type: "hash", value: short }],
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

/** The GitHub API requests made, as `commits/<hash>` or `pulls/<n>`. */
let requests: string[];

/**
 * Answer what the renderer asks, as a repository of {@link commits} on GitHub with the given pull requests
 * (`"login"` or `"login branch"` by number):
 * - `git rev-parse` of an abbreviated hash, through simple-git, failing for a commit the repository doesn't have;
 * - the pull requests associated with a commit, through Octokit: those that merely contain it, then the one that
 *   merged it, if any;
 * - a pull request by number, through Octokit, failing with a 404 for one there isn't.
 * With `failing`, every GitHub request fails, as when GitHub can't be reached.
 */
function mockGitHub(pullRequests: Record<number, string>, { failing = false } = {}): void {
    const revparse = async (args: string[]): Promise<string> => {
        const full = fullHash(args.at(-1)!.replace("^{commit}", ""));
        if (!(full in commits)) throw new Error("fatal: Needed a single revision");
        return full;
    };
    vi.mocked(simpleGit).mockReturnValue({ revparse } as unknown as SimpleGit);

    const pullRequest = (number: number, mergeCommit: string): object | undefined => {
        const [login, branch = "some-branch"] = pullRequests[number]?.split(" ") ?? [];
        return login ? { number, user: { login }, head: { ref: branch }, merge_commit_sha: mergeCommit } : undefined;
    };
    const request = async <T>(name: string, answer: () => T): Promise<{ data: T }> => {
        requests.push(name);
        if (failing) throw new Error("connect ECONNREFUSED");
        return { data: answer() };
    };
    const github = {
        rest: {
            repos: {
                listPullRequestsAssociatedWithCommit: ({ commit_sha }: { commit_sha: string }) =>
                    request(`commits/${commit_sha}`, () => [
                        // GitHub lists unrelated pull requests too, so put them first: the first result isn't the answer
                        ...(containing[commit_sha] ?? []).map((number) => pullRequest(number, "f".repeat(40))),
                        ...(commits[commit_sha] ? [pullRequest(commits[commit_sha], commit_sha)] : []),
                    ]),
            },
            pulls: {
                get: ({ pull_number }: { pull_number: number }) =>
                    request(`pulls/${pull_number}`, () => {
                        const found = pullRequest(pull_number, "e".repeat(40));
                        if (!found) throw Object.assign(new Error("Not Found"), { status: 404 });
                        return found;
                    }),
            },
        },
        paginate: async <P>(method: (params: P) => Promise<{ data: unknown[] }>, params: P) =>
            (await method(params)).data,
    };
    // A function, not an arrow function, as the renderer calls it with `new`
    vi.mocked(Octokit).mockImplementation(function () {
        return github;
    } as unknown as typeof Octokit);
}

describe("ReleaseNotesRenderer", () => {
    beforeEach(async () => {
        vi.resetModules();
        commits = {};
        containing = {};
        requests = [];
        ({ ReleaseNotesRenderer } = await import("./ReleaseNotesRenderer.ts"));
        mockGitHub({});
    });

    afterEach(() => {
        vi.resetAllMocks();
        vi.unstubAllEnvs();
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
        mockGitHub({ 1: "alice-gh", 2: "alice-gh", 7: "alice-gh", 8: "alice-gh", 9: "alice-gh" });
        const notes = await render([
            change("Desktop old", 1, { scope: "element-desktop" }),
            change("Web", 9, { scope: "element-web" }),
            change("Both old", 2),
            change("Desktop new", 8, { scope: "element-desktop" }),
            change("Both new", 7),
            change("B uncommitted"),
            change("A uncommitted"),
        ]);

        expect(notes.split("\n").slice(2)).toEqual([
            "* Both new ([#7](https://github.com/owner/repo/pull/7)). Contributed by @alice-gh.",
            "* Both old ([#2](https://github.com/owner/repo/pull/2)). Contributed by @alice-gh.",
            "* A uncommitted.",
            "* B uncommitted.",
            "* **Web:** Web ([#9](https://github.com/owner/repo/pull/9)). Contributed by @alice-gh.",
            "* **Desktop:** Desktop new ([#8](https://github.com/owner/repo/pull/8)). Contributed by @alice-gh.",
            "* **Desktop:** Desktop old ([#1](https://github.com/owner/repo/pull/1)). Contributed by @alice-gh.",
        ]);
    });

    it("renders the whole release group's changes, whichever project nx asks about", async () => {
        mockGitHub({ 1: "alice-gh", 2: "alice-gh", 3: "alice-gh" });
        const changes = [
            change("Both", 1),
            change("Web", 2, { scope: "element-web", affectedProjects: ["element-web"] }),
            change("Desktop", 3, { scope: "element-desktop", affectedProjects: ["element-desktop"] }),
        ];

        const notes = await render(changes, undefined, "element-web");
        expect(notes).toContain("* **Desktop:** Desktop");
        expect(await render(changes, undefined, "element-desktop")).toBe(notes);
        expect(await render(changes, undefined, null)).toBe(notes);
    });

    it("keeps further lines in the list item and drops a full stop before the link", async () => {
        mockGitHub({ 5: "alice-gh" });
        const notes = await render([change("Fix config.json handling.\n\nSee the docs:\n- one\n- two", 5)]);

        expect(notes.split("\n").slice(2)).toEqual([
            "* Fix config.json handling ([#5](https://github.com/owner/repo/pull/5)). Contributed by @alice-gh.",
            "",
            "  See the docs:",
            "  - one",
            "  - two",
        ]);
    });

    it("asks GitHub for the pull request that merged the commit, by its full hash", async () => {
        vi.stubEnv("GITHUB_TOKEN", "a-token");
        mockGitHub({ 5: "alice-gh" });
        const fix = change("Fix", 5);

        expect(await render([fix])).toContain("pull/5)). Contributed by @alice-gh.");
        expect(Octokit).toHaveBeenCalledWith({ auth: "a-token" });
        expect(requests).toEqual([`commits/${fullHash(fix.githubReferences![0].value)}`]);
    });

    it("goes by the pull request that merged the commit, not others that contain it", async () => {
        mockGitHub({ 5: "alice-gh", 6: "mallory-gh", 7: "bob-gh" });
        const fix = change("Fix", 5);
        // e.g. an unmerged pull request on a fork whose branch has the commit, and a later one built on it
        containing[fullHash(fix.githubReferences![0].value)] = [6, 7];

        expect(await render([fix])).toBe(
            "## 🐛 Bug Fixes\n\n* Fix ([#5](https://github.com/owner/repo/pull/5)). Contributed by @alice-gh.",
        );
    });

    it("links no pull request for a commit that none merged", async () => {
        mockGitHub({ 6: "mallory-gh" });
        // e.g. a security fix pushed straight to staging, which a fork's pull request happens to contain
        const fix = change("Fix a vulnerability", null);
        containing[fullHash(fix.githubReferences![0].value)] = [6];

        expect(await render([fix])).toBe("## 🐛 Bug Fixes\n\n* Fix a vulnerability. Contributed by Alice.");
    });

    it("links no pull request for a commit it can't find", async () => {
        const fix = change("Fix", 5);
        // e.g. the commit wasn't fetched
        delete commits[fullHash(fix.githubReferences![0].value)];

        expect(await render([fix])).toBe("## 🐛 Bug Fixes\n\n* Fix. Contributed by Alice.");
        expect(requests).toEqual([]);
    });

    it("looks up each commit and pull request once, however many times nx renders", async () => {
        mockGitHub({ 5: "alice-gh", 12: "alice-gh", 13: "RiotRobot backport-12-to-staging" });
        const changes = [
            change("Fix one", 5, { scope: "element-web" }),
            change("Fix another", 13, { scope: "element-desktop" }),
        ];
        // A second plan added by the first one's commit, as nx gives each plan the commit that added it
        changes.push({ ...changes[0], description: "\nFix a third\n" });

        await render(changes, undefined, "element-web");
        expect(await render(changes, undefined, "element-desktop")).toContain("Contributed by @alice-gh.");
        expect(requests.filter((request) => request.startsWith("commits/"))).toHaveLength(2);
        expect(requests.filter((request) => request === "pulls/12")).toHaveLength(1);
    });

    it("credits the pull request a backport came from, going by the backport bot's branch", async () => {
        mockGitHub({ 12: "alice-gh", 13: "RiotRobot backport-12-to-staging" });
        const robot = { authors: [{ name: "ElementRobot", email: "" }] };

        expect(await render([change("Fix", 13, robot)])).toBe(
            "## 🐛 Bug Fixes\n\n* Fix ([#12](https://github.com/owner/repo/pull/12)). Contributed by @alice-gh.",
        );
    });

    it("links the original of a backport without credit when it can't be looked up", async () => {
        mockGitHub({ 13: "RiotRobot backport-12-to-staging" });
        const robot = { authors: [{ name: "ElementRobot", email: "" }] };

        expect(await render([change("Fix", 13, robot)])).toBe(
            "## 🐛 Bug Fixes\n\n* Fix ([#12](https://github.com/owner/repo/pull/12)).",
        );
    });

    it("doesn't take a bot's other branches, or a person's branch name, as a backport", async () => {
        // Anyone can name a branch on their fork
        mockGitHub({ 12: "alice-gh", 15: "RiotRobot not-a-backport", 16: "mallory-gh backport-12-to-staging" });

        const notes = await render([change("By the bot", 15), change("By a person", 16)]);
        expect(notes).toContain(
            "* By a person ([#16](https://github.com/owner/repo/pull/16)). Contributed by @mallory-gh.",
        );
        expect(notes).toContain("* By the bot ([#15](https://github.com/owner/repo/pull/15)).");
        expect(requests).not.toContain("pulls/12");
    });

    it("doesn't credit bots", async () => {
        mockGitHub({ 20: "renovate[bot] renovate/things", 21: "RiotRobot" });
        const notes = await render([
            change("By a bot", 20),
            // The release bot opens other pull requests than backports
            change("By the backport bot", 21),
            // Without a pull request, the commit author's name decides
            change("By the release bot", null, { authors: [{ name: "RiotRobot", email: "" }] }),
            change("By the backport bot's commit", null, { authors: [{ name: "ElementRobot", email: "" }] }),
            change("By an app", null, { authors: [{ name: "dependabot[bot]", email: "" }] }),
        ]);

        expect(notes).not.toContain("Contributed by");
        expect(notes).toContain("* By the backport bot ([#21](https://github.com/owner/repo/pull/21)).");
    });

    it("falls back to the commit author's name without a link when GitHub can't be asked", async () => {
        mockGitHub({ 5: "alice-gh" }, { failing: true });

        expect(await render([change("Fix", 5)])).toBe("## 🐛 Bug Fixes\n\n* Fix. Contributed by Alice.");
    });

    it("leaves out links and lookups when the repository isn't on GitHub", async () => {
        mockGitHub({ 5: "alice-gh" });
        const notes = await render([change("Fix", 5)], fakeRemoteReleaseClient(null));

        expect(notes).toBe("## 🐛 Bug Fixes\n\n* Fix. Contributed by Alice.");
        expect(requests).toEqual([]);
    });
});
