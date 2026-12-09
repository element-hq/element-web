/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import fs from "node:fs/promises";
import path from "node:path";
import type { Connect, HtmlTagDescriptor, Plugin, ResolvedConfig } from "vite";

/** Options for {@link htmlPages}. */
interface Options {
    /**
     * The pages to build, from the path each is served at (relative to the output directory) to the
     * path of its template (relative to the project root).
     *
     * Templates refer to scripts and assets by root-relative paths, such as `/src/vector/index.ts`, as
     * they are not served from where they live.
     */
    pages: Record<string, string>;
    /** Values to substitute for `%NAME%` placeholders in the templates. */
    variables: Record<string, string>;
    /** The page to add the theme stylesheets to, as a key of `pages`. */
    themesPage: string;
    /** The theme stylesheets, from the rollup input name (`theme-<name>`) to their path relative to the project root. */
    themes: Record<string, string>;
    /**
     * Fonts to preload in the build of `themesPage`, matched against their file names relative to the
     * output directory, such as `fonts/inter-latin-400-normal.0123abc.woff2`.
     */
    preloadFonts?: RegExp;
}

/**
 * Builds HTML pages whose templates live somewhere other than where they are served, such as
 * `src/vector/index.html` as `index.html`.
 *
 * Vite names each page after where it lives under the project root, so each page is given an id at
 * the path it is served at, and that id loads the template. The dev server, which looks for pages
 * on disk, gets a middleware which does the same.
 *
 * It also replaces `%NAME%` placeholders in the templates, and adds the theme stylesheets to the
 * main page, disabled, for `theme.ts` to switch between, and preloads the fonts it is told to.
 *
 * A template can include the contents of a file, such as an icon to style as part of the page, with
 * `<!--#inline "@vector-im/compound-design-tokens/icons/video-call-solid.svg"-->`. The path is resolved
 * as an import from the template would be.
 */
export function htmlPages(options: Options): Plugin {
    let config: ResolvedConfig;
    // From the absolute id of each page to the absolute path of its template
    const templates = new Map<string, string>();

    /**
     * Replaces the `<!--#inline "..."-->` directives in a template with the contents of the files they name.
     *
     * @param html - The template.
     * @param resolve - Resolves an import from the template.
     * @returns The template, with the files included, and the files it included.
     */
    async function inlineFiles(
        html: string,
        resolve: (specifier: string) => Promise<string | undefined>,
    ): Promise<{ html: string; files: string[] }> {
        const directive = /<!--#inline "([^"]+)"-->/g;
        const files: string[] = [];
        const contents = new Map<string, string>();
        for (const [, specifier] of html.matchAll(directive)) {
            const file = await resolve(specifier);
            if (!file) throw new Error(`Cannot find ${specifier} to inline`);
            files.push(file);
            contents.set(specifier, (await fs.readFile(file, "utf-8")).trim());
        }
        return { html: html.replace(directive, (_, specifier: string) => contents.get(specifier)!), files };
    }

    // Titles are the theme names with a capital first letter, such as `Light-high-contrast`
    const themeTitle = (inputName: string): string => {
        const name = inputName.replace(/^theme-/, "");
        return name.charAt(0).toUpperCase() + name.slice(1);
    };

    return {
        name: "element-web:html-pages",
        enforce: "pre",

        configResolved(resolvedConfig) {
            config = resolvedConfig;
            for (const [page, template] of Object.entries(options.pages)) {
                templates.set(path.resolve(config.root, page), path.resolve(config.root, template));
            }
        },

        resolveId(id) {
            return templates.has(id) ? id : null;
        },

        async load(id) {
            const template = templates.get(id);
            if (!template) return null;
            this.addWatchFile(template);
            const { html, files } = await inlineFiles(
                await fs.readFile(template, "utf-8"),
                async (specifier) => (await this.resolve(specifier, template))?.id,
            );
            files.forEach((file) => this.addWatchFile(file));
            return html;
        },

        configureServer(server) {
            const servePage: Connect.NextHandleFunction = async (req, res, next) => {
                const url = new URL(req.url!, "http://localhost");
                let page = decodeURIComponent(url.pathname).slice(1);
                if (page === "" || page.endsWith("/")) page += "index.html";

                const template = templates.get(path.resolve(config.root, page));
                if (!template) return next();

                try {
                    const { html: templateHtml } = await inlineFiles(
                        await fs.readFile(template, "utf-8"),
                        async (specifier) =>
                            (await server.environments.client.pluginContainer.resolveId(specifier, template))?.id,
                    );
                    const html = await server.transformIndexHtml("/" + page, templateHtml, req.originalUrl);
                    res.setHeader("Content-Type", "text/html");
                    res.end(html);
                } catch (e) {
                    next(e);
                }
            };
            server.middlewares.use(servePage);
        },

        transformIndexHtml: {
            // After Vite has added its own tags, as the theme stylesheets must come after `bundle.css`
            order: "post",
            handler(html, ctx) {
                html = html.replace(/%([A-Z_]+)%/g, (match, name: string) => options.variables[name] ?? match);

                const page = ctx.path.slice(1);
                if (page !== options.themesPage) return html;

                // `bundle.css` declares the order of the cascade layers, so it must come first: whichever
                // stylesheet mentions a layer first decides where it goes.
                const tags: HtmlTagDescriptor[] = [];
                for (const [inputName, file] of Object.entries(options.themes)) {
                    let href: string;
                    if (ctx.server) {
                        // The dev server compiles a stylesheet requested by its source path
                        href = "/" + file;
                    } else {
                        const css = Object.values(ctx.bundle ?? {}).find(
                            (output) => output.type === "asset" && output.names.includes(`${inputName}.css`),
                        );
                        if (!css) throw new Error(`No stylesheet was built for ${inputName}`);
                        href = path.posix.relative(path.posix.dirname(page), css.fileName);
                    }

                    const title = themeTitle(inputName);
                    tags.push({
                        tag: "link",
                        // `theme.ts` finds the themes by `data-mx-theme`, and enables the one in use
                        attrs: { "rel": "stylesheet", "disabled": "disabled", "data-mx-theme": title, title, href },
                        // The dev server adds the CSS the app imports to the end of the head, at runtime
                        injectTo: ctx.server ? "body" : "head",
                    });
                }

                // The browser only finds the fonts once a theme stylesheet is enabled and the text laid out, and
                // shows the text in a fallback font meanwhile. The dev server has no font files to name up front.
                if (options.preloadFonts && !ctx.server) {
                    for (const output of Object.values(ctx.bundle ?? {})) {
                        if (output.type !== "asset" || !options.preloadFonts.test(output.fileName)) continue;
                        tags.push({
                            tag: "link",
                            attrs: {
                                rel: "preload",
                                as: "font",
                                type: "font/woff2",
                                href: path.posix.relative(path.posix.dirname(page), output.fileName),
                                crossorigin: "anonymous",
                            },
                            injectTo: "head",
                        });
                    }
                }

                return { html, tags };
            },
        },
    };
}
