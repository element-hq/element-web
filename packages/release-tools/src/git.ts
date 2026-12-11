/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { execFileSync } from "node:child_process";

/** Run git in `cwd` and return its trimmed stdout. Throws if git exits non-zero. */
export function git(args: string[], cwd: string): string {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/** Like {@link git}, but returns undefined instead of throwing, for lookups that may legitimately fail. */
export function tryGit(args: string[], cwd: string): string | undefined {
    try {
        return git(args, cwd);
    } catch {
        return undefined;
    }
}

/** All tag names in the repository. */
export function listTags(cwd: string): string[] {
    return git(["tag", "--list"], cwd).split("\n").filter(Boolean);
}

/** The contents of `path` at `ref`, or undefined if it does not exist there. */
export function showFile(ref: string, path: string, cwd: string): string | undefined {
    return tryGit(["show", `${ref}:${path}`], cwd);
}

/** The names of the files directly inside `dir` at `ref`; empty if the directory does not exist there. */
export function listFilesAt(ref: string, dir: string, cwd: string): string[] {
    const out = tryGit(["ls-tree", "--name-only", `${ref}:${dir}`], cwd);
    return out ? out.split("\n").filter(Boolean) : [];
}

/** The commit that added a file. */
export interface AddingCommit {
    sha: string;
    subject: string;
    authorName: string;
}

/**
 * Find the commit that added `path`, searching the history of `ref`.
 * With squash merges this is the commit of the pull request that added the file.
 */
export function findAddingCommit(path: string, ref: string, cwd: string): AddingCommit | undefined {
    const out = tryGit(
        ["--literal-pathspecs", "log", ref, "--diff-filter=A", "-n1", "--format=%H%x00%s%x00%an", "--", path],
        cwd,
    );
    if (!out) return undefined;
    const [sha, subject, authorName] = out.split("\0");
    return { sha, subject, authorName };
}
