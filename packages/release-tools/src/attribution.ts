/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { findAddingCommit } from "./git.ts";
import { type VersionPlan } from "./versionPlans.ts";

/** Who to credit for a change, and the pull request that made it. */
export interface Attribution {
    pr?: number;
    /** GitHub login, when it could be looked up. */
    login?: string;
    /** Git author name, used when no login is available. */
    name?: string;
}

/** How to work out attributions. */
export interface AttributionOptions {
    /** Repository root. */
    cwd: string;
    /** The ref whose history added the plans. Defaults to `HEAD`. */
    ref?: string;
    /** `owner/name` of the GitHub repository, for looking up pull request authors. */
    repository?: string;
    /** GitHub token; without one, the git author name is used instead of a login. */
    token?: string;
    /** Injected for tests. */
    fetch?: typeof fetch;
}

/** Accounts we never credit, matching release-drafter's `exclude-contributors`. */
const NO_CREDIT = /^(RiotRobot|.+\[bot\])$/i;

function prFromSubject(subject: string): number | undefined {
    const match = /\(#(\d+)\)$/.exec(subject);
    return match ? Number(match[1]) : undefined;
}

/** Looks up pull request authors on GitHub, caching the results. */
class PullRequestAuthors {
    private readonly cache = new Map<number, Promise<string | undefined>>();
    private readonly repository: string;
    private readonly token: string;
    private readonly fetchFn: typeof fetch;

    public constructor(repository: string, token: string, fetchFn: typeof fetch) {
        this.repository = repository;
        this.token = token;
        this.fetchFn = fetchFn;
    }

    public get(pr: number): Promise<string | undefined> {
        let login = this.cache.get(pr);
        if (!login) {
            login = this.lookUp(pr);
            this.cache.set(pr, login);
        }
        return login;
    }

    private async lookUp(pr: number): Promise<string | undefined> {
        const response = await this.fetchFn(`https://api.github.com/repos/${this.repository}/pulls/${pr}`, {
            headers: { Authorization: `Bearer ${this.token}`, Accept: "application/vnd.github+json" },
        });
        if (!response.ok) return undefined;
        const body = (await response.json()) as { user?: { login?: string } };
        return body.user?.login;
    }
}

/** Works out attributions for version plans. */
export class Attributor {
    private readonly options: AttributionOptions;
    private readonly authors?: PullRequestAuthors;

    public constructor(options: AttributionOptions) {
        this.options = options;
        if (options.token && options.repository) {
            this.authors = new PullRequestAuthors(options.repository, options.token, options.fetch ?? fetch);
        }
    }

    /**
     * Attribute a plan to the pull request that added it: the squash-merge commit that added the file.
     */
    public async attribute(plan: VersionPlan): Promise<Attribution> {
        const { cwd, ref = "HEAD" } = this.options;
        const commit = findAddingCommit(plan.path, ref, cwd);
        const pr = commit && prFromSubject(commit.subject);
        const login = pr !== undefined ? await this.authors?.get(pr) : undefined;
        const name = commit?.authorName;

        if ((login && NO_CREDIT.test(login)) || (!login && name && NO_CREDIT.test(name))) return { pr };
        return { pr, login, name: login ? undefined : name };
    }
}
