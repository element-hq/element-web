/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";

import { listFilesAt, showFile } from "./git.ts";

/** Where nx keeps version plans, relative to the repository root. */
export const PLANS_DIR = ".nx/version-plans";

/** Which app(s) a change applies to. */
export type AppScope = "both" | "web" | "desktop";

/** Plan targets for the apps (the `element-apps` release group or one of its projects), and their scope. */
const APP_TARGETS: Record<string, AppScope> = {
    "element-apps": "both",
    "element-web": "web",
    "element-desktop": "desktop",
};

/** A parsed version plan file. */
export interface VersionPlan {
    /** File name within {@link PLANS_DIR}. */
    fileName: string;
    /** Path relative to the repository root. */
    path: string;
    /** The one project or release group the plan is for, e.g. `element-apps`. */
    target: string;
    /** The bump keyword, e.g. `feat`. */
    bump: string;
    /** The changelog text. */
    body: string;
}

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

/**
 * Parse a version plan file.
 *
 * nx allows a plan to name several projects, but we require exactly one: a change to several projects gets one
 * plan per project. That way each plan is released, and removed, as a whole, and `element-apps` is the only way to
 * describe a change to both apps.
 *
 * @throws if the file has no front matter, its front matter is not a YAML mapping of strings, or it doesn't
 *     name exactly one project or release group.
 */
export function parseVersionPlan(fileName: string, content: string): VersionPlan {
    const match = FRONT_MATTER.exec(content);
    if (!match) throw new Error(`Version plan ${fileName} has no front matter`);
    const [, frontMatter, body] = match;

    // Parse with a real YAML parser so we read exactly what nx reads (comments are dropped)
    const parsed: unknown = parse(frontMatter) ?? {};
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`Version plan ${fileName} front matter must be a mapping`);
    }
    const entries = Object.entries(parsed);
    if (entries.length !== 1) {
        const named = entries.length ? `names ${entries.map(([key]) => key).join(", ")}` : "doesn't name a project";
        throw new Error(
            `Version plan ${fileName} ${named}: each version plan must name exactly one project or release group. ` +
                "Use one file per project, and `element-apps` for a change to both Element Web and Element Desktop.",
        );
    }
    const [[target, bump]] = entries;
    if (typeof bump !== "string") throw new Error(`Version plan ${fileName} has a non-string bump for ${target}`);

    return { fileName, path: `${PLANS_DIR}/${fileName}`, target, bump, body: body.trim() };
}

function versionPlanFiles(cwd: string): string[] {
    const dir = path.join(cwd, PLANS_DIR);
    return existsSync(dir) ? readdirSync(dir).sort() : [];
}

/**
 * Read every version plan in the working tree of `cwd`. Returns an empty list if there are none.
 * @throws if any plan is invalid; see {@link parseVersionPlan}.
 */
export function readVersionPlans(cwd: string): VersionPlan[] {
    return versionPlanFiles(cwd).map((fileName) =>
        parseVersionPlan(fileName, readFileSync(path.join(cwd, PLANS_DIR, fileName), "utf8")),
    );
}

/**
 * Check every version plan in the working tree of `cwd`.
 * @returns a message for each invalid plan; empty if all are valid.
 */
export function findInvalidVersionPlans(cwd: string): string[] {
    const problems: string[] = [];
    for (const fileName of versionPlanFiles(cwd)) {
        try {
            parseVersionPlan(fileName, readFileSync(path.join(cwd, PLANS_DIR, fileName), "utf8"));
        } catch (error) {
            problems.push(error instanceof Error ? error.message : String(error));
        }
    }
    return problems;
}

/**
 * Read every version plan as it was at `ref` (a tag, branch or commit).
 * @throws if any plan is invalid; see {@link parseVersionPlan}.
 */
export function readVersionPlansAt(ref: string, cwd: string): VersionPlan[] {
    return listFilesAt(ref, PLANS_DIR, cwd)
        .sort()
        .map((fileName) => parseVersionPlan(fileName, showFile(ref, `${PLANS_DIR}/${fileName}`, cwd) ?? ""));
}

/** Whether the plan describes a change to the apps. */
export function isAppPlan(plan: VersionPlan): boolean {
    return Object.hasOwn(APP_TARGETS, plan.target);
}

/**
 * Which app(s) the plan applies to.
 * @throws if the plan isn't for the apps.
 */
export function planScope(plan: VersionPlan): AppScope {
    if (!isAppPlan(plan)) throw new Error(`Version plan ${plan.fileName} is not for the apps`);
    return APP_TARGETS[plan.target];
}
