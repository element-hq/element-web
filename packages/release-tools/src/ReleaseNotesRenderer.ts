/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { execFile } from "node:child_process";
import changelogRenderer, { type ChangelogChange } from "nx/release/changelog-renderer";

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
    /** The GitHub login of whoever opened it. */
    login: string;
    /** The branch it was opened from. */
    branch: string;
}

/** Pull requests already looked up, by `owner/repo#number`. Shared, as nx renders once per project. */
const pullRequests = new Map<string, Promise<PullRequest | undefined>>();

/** Run a command, giving its trimmed output, or undefined if it fails or prints nothing. */
function run(file: string, args: string[]): Promise<string | undefined> {
    return new Promise((resolve) => {
        execFile(file, args, (error, stdout) => resolve(error ? undefined : stdout.trim() || undefined));
    });
}

/**
 * The pull request that merged the commit which added a version plan: GitHub ends the subject of a squash merge
 * with its number. We read the subject ourselves because nx takes a reference from anywhere in it, including one
 * a title only quotes, as in `Revert "Fix a thing (#12)"`.
 */
async function mergedBy(change: ChangelogChange): Promise<number | undefined> {
    const commit = change.githubReferences?.find((ref) => ref.type === "hash")?.value;
    const subject = commit && (await run("git", ["log", "-1", "--format=%s", commit]));
    const match = /\(#(\d+)\)$/.exec(subject ?? "");
    return match ? Number(match[1]) : undefined;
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
        let pr = await mergedBy(change);
        let pullRequest = pr === undefined ? undefined : await this.lookUp(pr);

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

    /** Look a pull request up on GitHub. Gives undefined if that isn't possible. */
    private lookUp(pr: number): Promise<PullRequest | undefined> {
        const repository = this.remoteReleaseClient.getRemoteRepoData()?.slug;
        if (!repository) return Promise.resolve(undefined);

        const key = `${repository}#${pr}`;
        let pullRequest = pullRequests.get(key);
        if (!pullRequest) {
            // The gh CLI is on GitHub's runners and authenticates itself, from GH_TOKEN in CI
            const query = '.user.login + " " + .head.ref';
            pullRequest = run("gh", ["api", `repos/${repository}/pulls/${pr}`, "--jq", query]).then((output) => {
                const [login, branch = ""] = output?.split(" ") ?? [];
                return login ? { login, branch } : undefined;
            });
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
