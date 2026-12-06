/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { withMermaid } from "vitepress-plugin-mermaid";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const GITHUB_URL = "https://github.com/element-hq/element-web";

/**
 * Pages which only `@include` a file from elsewhere in the repo, mapped to that file's path from the repo root.
 * Links in the included file are relative to where it lives, not to the page including it.
 */
const INCLUDED_SOURCES: Record<string, string> = {
    "index.md": "README.md",
    "readme-element-web.md": "apps/web/README.md",
    "readme-element-desktop.md": "apps/desktop/README.md",
    "readme-shared-components.md": "packages/shared-components/README.md",
};
const PAGES_BY_SOURCE = Object.fromEntries(Object.entries(INCLUDED_SOURCES).map(([page, source]) => [source, page]));

/**
 * Rewrites a relative link written in the docs (or in a file they include) so that it works on the docs site.
 * Links to pages of the site become site-absolute links, so VitePress can check them for dead links.
 * Links to anything else in the repo point at the file on GitHub.
 *
 * @param href - the relative link as written in the markdown
 * @param currentPage - the page being rendered, relative to the docs directory
 * @returns the link to render
 * @throws if the link points to a file which does not exist in the repo
 */
function customPathResolver(href: string, currentPage: string): string {
    const [link, fragment] = href.split("#", 2);
    const hash = fragment ? `#${fragment}` : "";

    const source = INCLUDED_SOURCES[currentPage] ?? path.posix.join("docs", currentPage);
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(source), link));

    const page =
        PAGES_BY_SOURCE[target] ??
        (target.startsWith("docs/") && target.endsWith(".md") ? target.slice("docs/".length) : undefined);
    if (page) return `/${page}${hash}`;

    // VitePress only checks links to its own pages, so check links to the rest of the repo here
    const stat = fs.statSync(path.join(REPO_ROOT, target), { throwIfNoEntry: false });
    if (!stat) {
        throw new Error(`Link to missing file '${href}' in ${source}`);
    }
    return `${GITHUB_URL}/${stat.isDirectory() ? "tree" : "blob"}/develop/${target}${hash}`;
}

/**
 * Whether the given link is relative to the file it is written in, i.e. not an external, site-absolute or
 * same-page link.
 */
function isRelativeLink(href: string): boolean {
    return !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(href);
}

/**
 * Generates heading IDs the same way GitHub does, so that links to a heading work both on GitHub and on the site.
 * GitHub drops punctuation other than hyphens and underscores, and turns each space into a hyphen.
 */
function githubSlugify(heading: string): string {
    return heading
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
        .replace(/ /g, "-");
}

// https://vitepress.dev/reference/site-config
export default withMermaid({
    title: "Element Web & Desktop docs",
    description: "Documentation",
    srcExclude: ["changelogs"],
    vite: {
        optimizeDeps: {
            // vitepress-plugin-mermaid asks for some of mermaid's dependencies to be pre-bundled by bare name, which
            // pnpm doesn't make resolvable from here. The dev server then serves CommonJS ones such as dayjs and
            // elkjs unconverted and the site fails to load. Pre-bundling mermaid itself covers all of them.
            include: ["mermaid"],
        },
    },
    markdown: {
        anchor: { slugify: githubSlugify },
        config: (md) => {
            // Rewrite relative links so they work on the site, see customPathResolver
            const defaultRender =
                md.renderer.rules.link_open ||
                function (tokens, idx, options, env, self) {
                    return self.renderToken(tokens, idx, options);
                };

            md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
                const token = tokens[idx];
                const hrefIndex = token.attrIndex("href");

                if (hrefIndex >= 0) {
                    const href = token.attrs![hrefIndex][1];

                    if (isRelativeLink(href)) {
                        token.attrs![hrefIndex][1] = customPathResolver(href, env.relativePath);
                    }
                }
                return defaultRender(tokens, idx, options, env, self);
            };
        },
    },
    themeConfig: {
        nav: [
            { text: "Home", link: "/" },
            { text: "Website", link: "https://element.io/en" },
        ],

        search: {
            provider: "local",
        },

        sidebar: [
            {
                text: "README",
                items: [
                    { text: "Introduction", link: "/index" },
                    { text: "Element Web", link: "/readme-element-web" },
                    { text: "Element Desktop", link: "/readme-element-desktop" },
                    { text: "Shared Components", link: "/readme-shared-components" },
                ],
            },
            {
                text: "Usage",
                items: [
                    { text: "Betas", link: "/betas" },
                    { text: "Labs", link: "/labs" },
                ],
            },
            {
                text: "Setup",
                items: [
                    { text: "Install", link: "/install" },
                    { text: "Config", link: "/config" },
                    { text: "Custom home page", link: "/custom-home" },
                    { text: "Modules", link: "/modules" },
                    { text: "Kubernetes", link: "/kubernetes" },
                    { text: "Jitsi", link: "/jitsi" },
                    { text: "Encryption", link: "/e2ee" },
                ],
            },
            {
                text: "Build",
                items: [
                    {
                        text: "Desktop",
                        items: [
                            { text: "Native Node modules", link: "/native-node-modules" },
                            { text: "Windows requirements", link: "/windows-requirements" },
                            { text: "Debugging", link: "/debugging" },
                            { text: "Using gdb", link: "/gdb" },
                        ],
                    },
                ],
            },
            {
                text: "Distribution",
                items: [
                    { text: "Updates", link: "/updates" },
                    { text: "Packaging", link: "/packaging" },
                ],
            },
            {
                text: "Contribution",
                items: [
                    { text: "Choosing an issue", link: "/choosing-an-issue" },
                    { text: "Translation", link: "/translating" },
                    { text: "Netlify builds", link: "/pr-previews" },
                    { text: "Code review", link: "/review" },
                ],
            },
            {
                text: "Development",
                items: [
                    { text: "App load order", link: "/app-load.md" },
                    { text: "Translation", link: "/translating-dev.md" },
                    { text: "Theming", link: "/theming.md" },
                    { text: "Playwright end to end tests", link: "/playwright.md" },
                    { text: "Memory profiling", link: "/memory-profiles-and-leaks.md" },
                    { text: "Jitsi", link: "/jitsi-dev.md" },
                    { text: "Feature flags", link: "/feature-flags.md" },
                    { text: "OAuth and delegated authentication", link: "/oauth.md" },
                    { text: "Release Process (main app)", link: "/release.md" },
                    { text: "Module Release Process", link: "/moduleRelease.md" },
                    { text: "MVVM", link: "/MVVM.md" },
                    { text: "Settings", link: "/settings.md" },
                ],
            },
            {
                text: "Deep dive",
                items: [
                    { text: "Skinning", link: "/skinning" },
                    { text: "Cider editor", link: "/ciderEditor" },
                    { text: "Iconography", link: "/icons" },
                    { text: "Local echo", link: "/local-echo-dev" },
                    { text: "Media", link: "/media-handling" },
                    { text: "Room List", link: "/room-list" },
                    { text: "Scrolling", link: "/scrolling" },
                    { text: "Usercontent", link: "/usercontent" },
                    { text: "Widget layouts", link: "/widget-layouts" },
                    { text: "Automations", link: "/generated/automations" },
                ],
            },
        ],

        socialLinks: [{ icon: "github", link: "https://github.com/element-hq/element-web" }],
    },
});
