/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";

/** Where nx keeps version plans, relative to the workspace root. */
const PLANS_DIR = ".nx/version-plans";

/** The release group of Element Web & Desktop; see `release.groups` in nx.json. */
export const APP_GROUP = "element-apps";

/** What a version plan for the apps names: their release group or one of its projects. */
const APP_TARGETS = new Set([APP_GROUP, "element-web", "element-desktop"]);

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/;

/** The projects and release groups a version plan names. Throws if it has no front matter or isn't a mapping. */
function namedIn(content: string): string[] {
    const frontMatter = FRONT_MATTER.exec(content)?.[1];
    if (frontMatter === undefined) throw new Error("has no front matter");

    // Parse with a real YAML parser so we count what nx will read (comments are dropped)
    const parsed: unknown = parse(frontMatter) ?? {};
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("has front matter that isn't a mapping");
    }
    return Object.keys(parsed);
}

/**
 * Check the one rule we add to nx's own for version plans: each names exactly one project or release group.
 *
 * nx allows a plan to name several, but then the plan can't be released, or removed, as a whole: its projects are
 * released at different times. A change to several projects gets one plan for each, and `element-apps` is the only
 * way to describe a change to both apps. Everything else about a plan is checked by nx.
 *
 * @param root - the workspace root; every file in its version plans directory is checked.
 * @returns a message for each plan that breaks the rule; empty if none do.
 */
export function findInvalidVersionPlans(root: string): string[] {
    const dir = path.join(root, PLANS_DIR);
    const problems: string[] = [];
    for (const fileName of existsSync(dir) ? readdirSync(dir).sort() : []) {
        let problem: string | undefined;
        try {
            const named = namedIn(readFileSync(path.join(dir, fileName), "utf8"));
            if (named.length === 0) problem = "doesn't name a project";
            else if (named.length > 1) problem = `names ${named.join(", ")}`;
        } catch (error) {
            problem = error instanceof Error ? error.message : String(error);
        }
        if (problem) {
            problems.push(
                `Version plan ${fileName} ${problem}: each version plan must name exactly one project or release ` +
                    "group. Use one file per project, and `element-apps` for a change to both Element Web and " +
                    "Element Desktop.",
            );
        }
    }
    return problems;
}

function git(args: string[], root: string): string {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}

/**
 * List the version plans for Element Web & Desktop as they were at `ref` (a tag, branch or commit), leaving out those
 * for anything else that shares the directory, which is released separately.
 *
 * @param ref - where to look; it doesn't need to be checked out.
 * @param root - the workspace root.
 * @returns their paths relative to the workspace root. Empty if there were none.
 * @throws if `ref` doesn't exist.
 */
export function listAppPlansAt(ref: string, root: string): string[] {
    const files = git(["ls-tree", "-z", "--name-only", ref, `${PLANS_DIR}/`], root)
        .split("\0")
        .filter(Boolean);
    return files.filter((file) => {
        try {
            // Each plan names one project, so that decides whose it is
            const named = namedIn(git(["show", `${ref}:${file}`], root));
            return named.length === 1 && APP_TARGETS.has(named[0]);
        } catch {
            // Not a version plan we can read, so not one a release of the apps used
            return false;
        }
    });
}
