/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Attribution, type Attributor } from "./attribution.ts";
import { planScope, type AppScope, type VersionPlan } from "./versionPlans.ts";

/** A release notes section, in the order the sections are rendered. */
export type Category = "security" | "breaking" | "deprecation" | "feature" | "fix";

const SECTIONS: Record<Category, string> = {
    security: "🔒 Security",
    breaking: "🚨 BREAKING CHANGES",
    deprecation: "🦖 Deprecations",
    feature: "✨ Features",
    fix: "🐛 Bug Fixes",
};

const SCOPE_ORDER: AppScope[] = ["both", "web", "desktop"];
const SCOPE_PREFIX: Record<AppScope, string> = { both: "", web: "**Web:** ", desktop: "**Desktop:** " };

/** One line of the release notes. */
export interface NoteEntry {
    category: Category;
    scope: AppScope;
    text: string;
    attribution: Attribution;
}

/**
 * Work out which section a plan belongs in. A `Security:` or `Deprecation:` prefix on the text wins; otherwise
 * the bump keyword decides. The keyword never affects the version of the apps.
 * @throws for a keyword nx would not accept either.
 */
export function categorise(plan: VersionPlan): { category: Category; text: string } {
    const prefix = /^(Security|Deprecation):\s*/i.exec(plan.body);
    if (prefix) {
        const category = prefix[1].toLowerCase() === "security" ? "security" : "deprecation";
        return { category, text: plan.body.slice(prefix[0].length) };
    }

    switch (plan.bump) {
        case "major":
        case "premajor":
        case "feat!":
        case "fix!":
            return { category: "breaking", text: plan.body };
        case "minor":
        case "preminor":
        case "feat":
            return { category: "feature", text: plan.body };
        case "patch":
        case "prepatch":
        case "prerelease":
        case "fix":
            return { category: "fix", text: plan.body };
        default:
            throw new Error(`Version plan ${plan.fileName} has an unknown bump "${plan.bump}"`);
    }
}

/** Turn the app plans into release notes entries. */
export async function buildEntries(plans: VersionPlan[], attributor: Attributor): Promise<NoteEntry[]> {
    return Promise.all(
        plans.map(async (plan) => ({
            ...categorise(plan),
            scope: planScope(plan),
            attribution: await attributor.attribute(plan),
        })),
    );
}

function renderEntry(entry: NoteEntry, repositoryUrl: string): string {
    const [first, ...rest] = entry.text.split("\n");
    const { pr, login, name } = entry.attribution;
    let line = `* ${SCOPE_PREFIX[entry.scope]}${first.trim().replace(/\.$/, "")}`;
    if (pr !== undefined) line += ` ([#${pr}](${repositoryUrl}/pull/${pr}))`;
    line += ".";
    if (login) line += ` Contributed by @${login}.`;
    else if (name) line += ` Contributed by ${name}.`;
    // Further lines of a multi-line plan stay part of the same list item
    return [line, ...rest.map((l) => (l.trim() ? `  ${l}` : ""))].join("\n");
}

/**
 * Render the release notes, one section per category.
 * Within a section, changes to both apps come first, then web-only, then desktop-only, newest pull request first.
 */
export function renderNotes(entries: NoteEntry[], repositoryUrl: string): string {
    const sections: string[] = [];
    for (const [category, title] of Object.entries(SECTIONS) as [Category, string][]) {
        const inSection = entries
            .filter((entry) => entry.category === category)
            .sort(
                (a, b) =>
                    SCOPE_ORDER.indexOf(a.scope) - SCOPE_ORDER.indexOf(b.scope) ||
                    (b.attribution.pr ?? 0) - (a.attribution.pr ?? 0) ||
                    a.text.localeCompare(b.text),
            );
        if (inSection.length) {
            sections.push(`## ${title}\n\n${inSection.map((entry) => renderEntry(entry, repositoryUrl)).join("\n")}`);
        }
    }

    return sections.join("\n\n");
}
