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

/** The contents of `path` at `ref`, or undefined if it does not exist there. */
export function showFile(ref: string, path: string, cwd: string): string | undefined {
    return tryGit(["show", `${ref}:${path}`], cwd);
}

/** The names of the files directly inside `dir` at `ref`; empty if the directory does not exist there. */
export function listFilesAt(ref: string, dir: string, cwd: string): string[] {
    const out = tryGit(["ls-tree", "--name-only", `${ref}:${dir}`], cwd);
    return out ? out.split("\n").filter(Boolean) : [];
}
