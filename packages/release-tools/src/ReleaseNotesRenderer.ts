/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { env } from "node:process";
import { Octokit } from "@octokit/rest";
import changelogRenderer, { type ChangelogChange } from "nx/release/changelog-renderer";
import { simpleGit } from "simple-git";

// nx is CommonJS, so Node gives us its exports object where a bundler would give us the class itself
const DefaultChangelogRenderer = "default" in changelogRenderer ? changelogRenderer.default : changelogRenderer;

/** The release notes sections, in the order they are rendered. */
const SECTIONS = {
    security: "🔒 Security",
    breaking: "🚨 BREAKING CHANGES",
    deprecation: "🦖 Deprecations",
    feat: "✨ Features",
    fix: "🐛 Bug Fixes",
};
type Section = keyof typeof SECTIONS;

/** The projects of the `element-apps` release group, in the order their entries are listed, and how they are marked. */
const APPS: Record<string, string> = { "element-web": "**Web:** ", "element-desktop": "**Desktop:** " };

/** Accounts we never credit, matching release-drafter's `exclude-contributors`. */
const NO_CREDIT = /^(RiotRobot|ElementRobot|.+\[bot\])$/i;

/** The branch the backport bot opens a backport of pull request N from, e.g. `backport-36007-to-staging`. */
const BACKPORT_BRANCH = /^backport-(\d+)-to-/;

/** One line of the release notes. */
interface Entry {
    section: Section;
    /** The app the change is for, or undefined if it is for both. */
    app?: string;
    text: string;
    /** The pull request that made the change, if it came from one. */
    pr?: number;
    /** ` Contributed by ...` to end the line with, or an empty string. */
    credit: string;
}

/** What we need to know about a pull request. */
interface PullRequest {
    number: number;
    /** The GitHub login of whoever opened it. */
    login: string;
    /** The branch it was opened from. */
    branch: string;
}

/**
 * Pull requests already looked up: by `owner/repo#number`, and the one that merged a commit by `owner/repo@hash`.
 * Shared, as nx renders once per project.
 */
const pullRequests = new Map<string, Promise<PullRequest | undefined>>();

/** Read a pull request as the GitHub API gives it. */
function toPullRequest(data: {
    number: number;
    user: { login: string } | null;
    head: { ref: string };
}): PullRequest | undefined {
    return data.user ? { number: data.number, login: data.user.login, branch: data.head.ref } : undefined;
}

let octokit: Octokit | undefined;

/**
 * The GitHub API client, made when first needed. It authenticates with GITHUB_TOKEN if that is set, as in CI;
 * without it, requests are anonymous, which works for a public repository within a lower rate limit.
 */
function github(): Octokit {
    octokit ??= new Octokit({ auth: env.GITHUB_TOKEN });
    return octokit;
}

/**
 * The full hash of the commit that added a version plan. nx gives an abbreviated one (git's `%h`), which GitHub
 * would also accept, but we compare it with the full hash GitHub reports.
 */
async function commitOf(change: ChangelogChange): Promise<string | undefined> {
    const hash = change.githubReferences?.find((ref) => ref.type === "hash")?.value;
    if (!hash) return undefined;
    // A commit we can't read (e.g. not fetched) has no pull request we can find
    const full = await simpleGit()
        .revparse(["--verify", "--quiet", `${hash}^{commit}`])
        .catch(() => undefined);
    return full || undefined;
}

/**
 * Renders the changes nx read from version plans as the release notes for Element Web & Desktop, in the format
 * release-drafter gave us.
 *
 * nx provides each plan's text, whether it is a feature, fix or breaking change, the app it names (the `scope`) and
 * the commit that added it. Each plan names one project or release group (see `findInvalidVersionPlans`), so each
 * change is one plan.
 */
export class ReleaseNotesRenderer extends DefaultChangelogRenderer {
    public constructor(config: ConstructorParameters<typeof DefaultChangelogRenderer>[0]) {
        // nx asks for a changelog for each project of the release group, with only that project's changes. The apps
        // share their release notes, so render all of the group's changes whichever of them it asks for.
        super({ ...config, project: null });
    }

    public override async render(): Promise<string> {
        const entries = await Promise.all(this.changes.map((change) => this.toEntry(change)));
        entries.sort(
            (a, b) =>
                // Changes to both apps first, then one app at a time, newest pull request first
                Object.keys(APPS).indexOf(a.app ?? "") - Object.keys(APPS).indexOf(b.app ?? "") ||
                (b.pr ?? 0) - (a.pr ?? 0) ||
                a.text.localeCompare(b.text),
        );

        const sections: string[] = [];
        for (const [section, title] of Object.entries(SECTIONS)) {
            const lines = entries.filter((entry) => entry.section === section).map((entry) => this.renderEntry(entry));
            if (lines.length) sections.push(`## ${title}\n\n${lines.join("\n")}`);
        }
        return sections.join("\n\n");
    }

    private async toEntry(change: ChangelogChange): Promise<Entry> {
        const body = change.description.trim();
        // A `Security:` or `Deprecation:` prefix on the text picks the section; otherwise the bump keyword does
        const prefix = /^(Security|Deprecation):\s*/i.exec(body);
        let section: Section = change.isBreaking ? "breaking" : change.type === "feat" ? "feat" : "fix";
        if (prefix) section = prefix[1].toLowerCase() === "security" ? "security" : "deprecation";

        return {
            section,
            // A plan that names the release group has no scope
            app: change.scope || undefined,
            text: body.slice(prefix?.[0].length ?? 0),
            ...(await this.attribute(change)),
        };
    }

    /** Work out the pull request to link and who to credit, from the commit that added the version plan. */
    private async attribute(change: ChangelogChange): Promise<Pick<Entry, "pr" | "credit">> {
        let pullRequest = await this.mergedBy(change);
        let pr = pullRequest?.number;

        // The backport bot opens its pull requests from a branch named after the one it is backporting, which is
        // the one to link and credit. Only its own branches count: anyone can name a branch on a fork.
        const backportOf = pullRequest && NO_CREDIT.test(pullRequest.login) && BACKPORT_BRANCH.exec(pullRequest.branch);
        if (backportOf) {
            pr = Number(backportOf[1]);
            pullRequest = await this.lookUp(pr);
        }

        // Without a login (no pull request, or the lookup failed) fall back to the name of the commit's author
        const login = pullRequest?.login;
        const name = login ?? change.authors?.[0]?.name;
        if (!name || NO_CREDIT.test(name)) return { pr, credit: "" };
        return { pr, credit: ` Contributed by ${login ? "@" : ""}${name}.` };
    }

    /**
     * Ask GitHub for the pull request that merged the commit which added a version plan: the one whose merge commit
     * it is. GitHub also lists pull requests that merely contain the commit, such as unmerged ones on forks.
     * Gives undefined for a commit that no pull request merged (e.g. one pushed directly), or if the lookup fails.
     */
    private async mergedBy(change: ChangelogChange): Promise<PullRequest | undefined> {
        const repo = this.repository();
        const commit = repo && (await commitOf(change));
        if (!commit) return undefined;

        return this.cached(`${repo.owner}/${repo.repo}@${commit}`, async () => {
            const listed = await github().paginate(github().rest.repos.listPullRequestsAssociatedWithCommit, {
                ...repo,
                commit_sha: commit,
                per_page: 100,
            });
            const merging = listed.find((pullRequest) => pullRequest.merge_commit_sha === commit);
            return merging && toPullRequest(merging);
        });
    }

    /** Look a pull request up on GitHub. Gives undefined if that isn't possible. */
    private lookUp(pr: number): Promise<PullRequest | undefined> {
        const repo = this.repository();
        if (!repo) return Promise.resolve(undefined);
        return this.cached(`${repo.owner}/${repo.repo}#${pr}`, async () => {
            const { data } = await github().rest.pulls.get({ ...repo, pull_number: pr });
            return toPullRequest(data);
        });
    }

    /** The GitHub repository the release is for, or undefined if it isn't on GitHub. */
    private repository(): { owner: string; repo: string } | undefined {
        const [owner, repo] = this.remoteReleaseClient.getRemoteRepoData()?.slug.split("/") ?? [];
        return owner && repo ? { owner, repo } : undefined;
    }

    /** Look a pull request up once per key, giving undefined if the lookup fails. */
    private cached(key: string, lookUp: () => Promise<PullRequest | undefined>): Promise<PullRequest | undefined> {
        let pullRequest = pullRequests.get(key);
        if (!pullRequest) {
            pullRequest = lookUp().catch(() => undefined);
            pullRequests.set(key, pullRequest);
        }
        return pullRequest;
    }

    private renderEntry({ app, text, pr, credit }: Entry): string {
        const [first, ...rest] = text.split("\n");
        let line = `* ${app ? (APPS[app] ?? `**${app}:** `) : ""}${first.trim().replace(/\.$/, "")}`;
        if (pr !== undefined && this.remoteReleaseClient.getRemoteRepoData()) {
            line += this.remoteReleaseClient.formatReferences([{ type: "pull-request", value: `#${pr}` }]);
        }
        line += `.${credit}`;
        // Further lines of a multi-line plan stay part of the same list item
        return [line, ...rest.map((l) => (l.trim() ? `  ${l}` : ""))].join("\n");
    }
}
