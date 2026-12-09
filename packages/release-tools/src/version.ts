/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

type Triple = [number, number, number];

function parseFinal(tag: string): Triple | undefined {
    const match = /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag);
    return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}

function compare(a: Triple, b: Triple): number {
    return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/**
 * The most recent final app release tag (`vX.Y.Z`), ignoring release candidates and module tags.
 * @returns undefined if there is no final release yet.
 */
export function latestFinalTag(tags: string[]): string | undefined {
    let best: Triple | undefined;
    for (const tag of tags) {
        const version = parseFinal(tag);
        if (version && (!best || compare(version, best) > 0)) best = version;
    }
    return best && `v${best.join(".")}`;
}

/**
 * The final release that a release of `version` follows: the highest final tag below it. Versions are compared
 * rather than git history, because release branches won't contain each other's tags.
 * @returns undefined if there is no earlier final release.
 */
export function previousFinalTag(tags: string[], version: string): string | undefined {
    const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version);
    if (!match) throw new Error(`Not a version: ${version}`);
    const limit: Triple = [Number(match[1]), Number(match[2]), Number(match[3])];
    let best: Triple | undefined;
    for (const tag of tags) {
        const candidate = parseFinal(tag);
        if (candidate && compare(candidate, limit) < 0 && (!best || compare(candidate, best) > 0)) best = candidate;
    }
    return best && `v${best.join(".")}`;
}

/**
 * The tag for the next release candidate, as release-drafter resolved it: the patch after the latest final
 * release, with an `-rc.N` suffix one higher than any existing candidate for that version, starting at `rc.0`.
 */
export function nextVersion(tags: string[], preid = "rc"): string {
    const latest = latestFinalTag(tags);
    if (!latest) throw new Error("No final release tag (vX.Y.Z) found");
    const [major, minor, patch] = parseFinal(latest)!;
    const next = `${major}.${minor}.${patch + 1}`;

    const candidate = new RegExp(`^v${next.replaceAll(".", "\\.")}-${preid}\\.(\\d+)$`);
    const numbers = tags.map((tag) => candidate.exec(tag)?.[1]).filter((n) => n !== undefined);
    const rc = numbers.length ? Math.max(...numbers.map(Number)) + 1 : 0;
    return `v${next}-${preid}.${rc}`;
}
