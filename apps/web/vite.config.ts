/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import dotenv from "dotenv";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    defineConfig,
    normalizePath,
    searchForWorkspaceRoot,
    type AliasOptions,
    type CSSOptions,
    type Plugin,
    type PluginOption,
    type Rolldown,
} from "vite";
import svgr from "vite-plugin-svgr";
import { createMpaPlugin, type Page } from "vite-plugin-virtual-mpa";
import { analyzer } from "vite-bundle-analyzer";
import { viteStaticCopy, type Target } from "vite-plugin-static-copy";
import type { AcceptedPlugin, Plugin as PostcssPlugin } from "postcss";
import postcssScss from "postcss-scss";
import postcssSimpleVars from "postcss-simple-vars";
import postcssHexrgba from "postcss-hexrgba";
import postcssPresetEnv from "postcss-preset-env";
import postcssMixins from "postcss-mixins";
import postcssNested from "postcss-nested";

import { replacePlugin } from "rolldown/plugins";

import pkgJson from "./package.json" with { type: "json" };
import { parseEmojiDataWithoutSkins } from "./emojiData.ts";
import { sharedDefine, svgrOptions } from "./vite/shared.ts";
import { i18n } from "./vite/i18n.ts";
import { retryDynamicImports } from "./vite/retryDynamicImports.ts";
import sourcemaps from "rollup-plugin-sourcemaps2";
import type { sentryVitePlugin as sentryVitePluginType } from "@sentry/vite-plugin";

let sentryVitePlugin: typeof sentryVitePluginType | undefined;
// This plugin throws an error on import on some platforms like ppc64le & s390x even if the plugin isn't called,
// so we import it conditionally.
if (process.env.SENTRY_DSN) {
    try {
        ({ sentryVitePlugin } = await import("@sentry/vite-plugin"));
    } catch (e) {
        console.warn("Failed to load sentry plugin", e);
    }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({ quiet: true });

/** Where the build lists the packages it bundles and their licences. */
const LICENSE_FILE_NAME = "licenses.json";

/**
 * Where the build writes its scripts, stylesheets, workers and the assets they use, such as images and fonts.
 * Every file in it has a hash of its contents in its name, so a deployment can keep serving files from earlier
 * builds alongside its own, for pages loaded from them. The one exception is the opus decoder's WASM; see
 * `assetPath`.
 */
const BUNDLES_DIR = "bundles";

/**
 * The image which link previews show for Element (`og:image`), by its path in the build, which copies it from `res/` as
 * it is. Link previews need its absolute URL, which `renderBuiltUrl` gives it; see `BASE_URI`.
 */
const OG_IMAGE = "themes/element/img/logos/opengraph.png";

/**
 * The service worker, which the build writes to `sw.js`; update WebPlatform if this changes. It is built on its
 * own, as a single module: it would otherwise share chunks with the app, and run all of their code.
 */
const SERVICE_WORKER_ENTRY = "src/serviceworker/index.ts";

/**
 * The usercontent pages, by the name of the environment which builds the script each loads, and the name the
 * script is written to. They run in sandboxed iframes with an opaque
 * origin, which fetch module scripts with CORS, which the server hosting Element need not allow. So the build
 * makes each page's script a single classic script of its own; see {@link usercontentPage}. The dev server
 * allows CORS, so it serves the pages as they are.
 */
const usercontentPages: Record<
    string,
    { page: `${string}.html`; template: `${string}.html`; entry: string; script: string }
> = {
    // The sandbox for encrypted attachments (separate for iframing)
    usercontent: {
        page: "usercontent/index.html",
        template: "src/usercontent/index.html",
        entry: "src/usercontent/index.ts",
        script: "usercontent",
    },
    // The PDF viewer's usercontent target (see docs/usercontent.md)
    usercontentPdf: {
        page: "usercontent/pdf/index.html",
        template: "src/usercontent/pdf/index.html",
        entry: "src/usercontent/pdf/index.ts",
        script: "usercontent-pdf",
    },
};

// Get the root of a node_modules dependency the name of its import
function getPackageRoot(dep: string, target = "package.json"): string {
    const targetPath = import.meta.resolve(`${dep}${target ? "/" + target : ""}`);
    return path.dirname(fileURLToPath(targetPath));
}

/** A target for `viteStaticCopy`, copying a file to the root of the output. */
function copyFile(file: string): Target {
    return { src: normalizePath(path.resolve(__dirname, file)), dest: ".", rename: { stripBase: true } };
}

/** A target for `viteStaticCopy`, copying everything in a directory, wherever it is, to `dest` in the output. */
function copyDir(dir: string, dest: string): Target {
    const srcDir = path.resolve(__dirname, dir);
    return {
        src: normalizePath(srcDir) + "/**/*",
        dest,
        rename: (_name, _extension, fullPath) => ({ stripBase: true, name: path.relative(srcDir, fullPath) }),
    };
}

/**
 * Only runs a PostCSS plugin on our own `.pcss` stylesheets (and what they import), not on plain CSS.
 */
function forPcssOnly(plugin: AcceptedPlugin): PostcssPlugin {
    const pcssPlugin = plugin as PostcssPlugin;
    return {
        postcssPlugin: `${pcssPlugin.postcssPlugin}:pcss-only`,
        prepare(result) {
            if (!/\.pcss(\?|$)/.test(result.opts.from ?? "")) return {};
            return pcssPlugin.prepare ? { ...pcssPlugin, ...pcssPlugin.prepare(result) } : pcssPlugin;
        },
    };
}

/**
 * Finds the global object with `globalThis` rather than `new Function("return this")()`, which the CSP blocks.
 * opus-recorder's webpack-built code tries `this` first, which finds nothing in strict code such as our bundle.
 */
function globalObjectWithoutEval(): Rolldown.Plugin {
    // The delimiters mark where the text may start and end: the default, word boundaries, cannot end after `)`
    return replacePlugin({ 'new Function("return this")()': "globalThis" }, { delimiters: ["", ""] });
}

/**
 * Drops the unused skin tone variations from the emoji data, which is loaded at startup. See `emojiData.ts`.
 */
function emojiDataWithoutSkins(): Plugin {
    return {
        name: "element-web:emoji-data-without-skins",
        enforce: "pre",
        transform(code, id) {
            if (!/emojibase-data[\\/]en[\\/]compact\.json$/.test(id)) return null;
            return { code: JSON.stringify(parseEmojiDataWithoutSkins(code)), map: null };
        },
    };
}

/**
 * Applies a plugin to the app's build only, rather than to the builds of the usercontent scripts too.
 */
function appOnly(plugin: Plugin | Plugin[] | undefined): Plugin | Plugin[] | undefined {
    for (const p of [plugin ?? []].flat()) {
        p.applyToEnvironment = (environment) => environment.name === "client";
    }
    return plugin;
}

/**
 * Gives the pages `createMpaPlugin` makes as the input of the app's build only. The plugin gives them as the input
 * of every build, which would have the service worker's build, for one, make the pages too.
 */
function pagesForAppOnly(plugins: Plugin[]): Plugin[] {
    return plugins.map((plugin) => {
        const config = plugin.config;
        if (typeof config !== "function") return plugin;
        return {
            ...plugin,
            async config(userConfig, env) {
                const { build, ...rest } = (await config.call(this, userConfig, env)) ?? {};
                return { ...rest, environments: { client: { build } } };
            },
        };
    });
}

/**
 * Writes the page of each usercontent script's build, loading the classic script the build makes, and its
 * stylesheet, rather than the module the page names. See {@link usercontentPages}.
 */
function usercontentPage(): Plugin {
    return {
        name: "element-web:usercontent-page",
        applyToEnvironment: (environment) => environment.name in usercontentPages,
        generateBundle: {
            // After Vite has emitted the stylesheet
            order: "post",
            async handler(_options, bundle) {
                const { page, template: templatePath } = usercontentPages[this.environment.name];
                const tags = Object.values(bundle).flatMap((output) => {
                    const href = path.posix.relative(path.posix.dirname(page), output.fileName);
                    if (output.type === "chunk") return [`<script defer src="${href}"></script>`];
                    if (output.fileName.endsWith(".css")) return [`<link rel="stylesheet" href="${href}">`];
                    return [];
                });
                const template = await fs.promises.readFile(path.resolve(__dirname, templatePath), "utf-8");
                const source = template.replace(
                    /<script type="module" src="[^"]*"><\/script>/,
                    tags.join("\n        "),
                );
                this.emitFile({ type: "asset", fileName: page, source });
            },
        },
    };
}

/**
 * Fixes up the import maps which `build.chunkImportMap` adds to the pages.
 *
 * - Vite writes each import map with paths relative to the top of the app, but the browser takes them relative to
 *   the page, so this rewrites them for pages further down, such as `mobile_guide/index.html`.
 * - It allows each import map in its page's Content-Security-Policy, if the page has one, by a hash of its contents:
 *   an import map counts as an inline script, which the policy otherwise does not allow.
 * - It drops the copy of the import map Vite also writes to `importmap.json`, which nothing loads.
 */
function importMaps(): Plugin {
    const importMapRE = /(<script type="importmap"[^>]*>)([\s\S]*?)(<\/script>)/;
    return {
        name: "element-web:import-maps",
        apply: "build",
        applyToEnvironment: (environment) => environment.name === "client",
        generateBundle: {
            // After Vite has added the import maps to the pages, which it does last
            order: "post",
            handler(_options, bundle) {
                for (const asset of Object.values(bundle)) {
                    if (asset.type !== "asset" || !asset.fileName.endsWith(".html")) continue;
                    let html = asset.source.toString();
                    const importMap = importMapRE.exec(html);
                    if (!importMap) continue;

                    const toTop = path.posix.relative(path.posix.dirname(asset.fileName), ".") || ".";
                    const fromPage = (url: string): string => url.replace(/^\.\//, `${toTop}/`);
                    const { imports } = JSON.parse(importMap[2]) as { imports: Record<string, string> };
                    const map = JSON.stringify({
                        imports: Object.fromEntries(
                            Object.entries(imports).map(([k, v]) => [fromPage(k), fromPage(v)]),
                        ),
                    });
                    html = html.replace(
                        importMapRE,
                        (_, open: string, _map: string, close: string) => open + map + close,
                    );

                    if (/\bscript-src /.test(html)) {
                        // The hash is of the script's contents exactly as they appear in the page
                        const hash = createHash("sha256").update(map).digest("base64");
                        html = html.replace(/\bscript-src /, `script-src 'sha256-${hash}' `);
                    }
                    asset.source = html;
                }
                delete bundle["importmap.json"];
            },
        },
    };
}

/**
 * Serves the service worker at `sw.js` in the dev server, where the build writes it, so that it controls the
 * whole app.
 */
function serviceWorkerInDev(): Plugin {
    return {
        name: "element-web:service-worker-in-dev",
        apply: "serve",
        configureServer(server) {
            server.middlewares.use((req, _res, next) => {
                const url = new URL(req.url!, "http://localhost");
                if (url.pathname === "/sw.js") req.url = `/${SERVICE_WORKER_ENTRY}${url.search}`;
                next();
            });
        },
    };
}

/**
 * Writes the version to a file, which the app polls to find out when it has been updated.
 */
function versionFile(version: string): Plugin {
    return {
        name: "element-web:version-file",
        configureServer(server) {
            server.middlewares.use("/version", (req, res) => res.end(version));
        },
        generateBundle() {
            this.emitFile({ type: "asset", fileName: "version", source: version });
        },
    };
}

/**
 * Where to put the assets the build emits, such as images and fonts: in `BUNDLES_DIR`, with the other files the
 * build names after their contents.
 */
function assetFileNames(asset: Rolldown.PreRenderedAsset): string {
    return `${BUNDLES_DIR}/${assetPath(asset)}`;
}

/**
 * Where to put an asset in `BUNDLES_DIR`.
 *
 * Merges assets found via CSS and imports into a single tree, while also preserving directories under
 * e.g. `res` or similar, such as `img/[name].[hash:7][extname]`.
 */
function assetPath({ names, originalFileNames }: Rolldown.PreRenderedAsset): string {
    if (names[0]?.endsWith(".css")) return "[name].[hash][extname]";

    const name = "[name].[hash:7][extname]";
    const original = originalFileNames[0];
    if (!original) return name;
    const resourcePath = path.resolve(__dirname, original);

    // Keep the names the opus-recorder files have always had, so it is clear what they are for
    if (resourcePath.includes("opus-recorder")) {
        const fileName = path.basename(resourcePath);
        if (fileName === "encoderWorker.min.js") return "opus-encoderWorker.min.[hash:7][extname]";
        if (fileName === "decoderWorker.min.js") return "opus-decoderWorker.min.[hash:7][extname]";
        if (fileName === "waveWorker.min.js") return "wave-encoderWorker.min.[hash:7][extname]";
        // The decoder worker fetches its WASM by this name, next to itself, so it must not be hashed. It only
        // changes with opus-recorder, which is no longer developed.
        if (fileName === "decoderWorker.min.wasm") return "decoderWorker.min.wasm";
    }

    if (/\.(svg|gif|png|ttf|woff|woff2|xml|ico)$/.test(resourcePath)) {
        return getAssetOutputPath(name, resourcePath);
    }
    return name;
}

/**
 * Merge assets found via CSS and imports into a single tree, while also preserving
 * directories under e.g. `res` or similar.
 *
 * @param name The name to give the file, such as `[name].[hash:7][extname]`.
 * @param resourcePath The absolute path to the source file with unmodified name.
 * @returns The returned paths will look like `img/[name].[hash:7][extname]`.
 */
function getAssetOutputPath(name: string, resourcePath: string): string {
    const isKaTeX = resourcePath.includes("KaTeX");
    const isFontSource = resourcePath.includes("@fontsource");
    const mobileGuideAssetsPath = path.join("mobile_guide", "assets");
    const isMobileGuide = resourcePath.includes(mobileGuideAssetsPath);
    // `res` is the parent dir for our own assets in various layers
    // `dist` is the parent dir for KaTeX assets
    // `files` is the parent dir for @fontsource assets
    const prefix = /^.*[/\\](dist|res|files)[/\\]/;

    /**
     * Only needed for https://github.com/element-hq/element-web/pull/15939
     * If keeping this, we are not able to load external assets such as SVG
     * images coming from @vector-im/compound-web.
     */
    if (isKaTeX && !resourcePath.match(prefix)) {
        throw new Error(`Unexpected asset path: ${resourcePath}`);
    }
    let outputDir = path.dirname(resourcePath).replace(prefix, "");

    /**
     * Imports from Compound are "absolute", we need to strip out the prefix
     * coming before the npm package name.
     *
     * This logic is scoped to compound packages for now as they are the only
     * package that imports external assets. This might need to be made more
     * generic in the future
     */
    const compoundImportsPrefix = /@vector-im(?:\\|\/)compound-(.*?)(?:\\|\/)/;
    const compoundMatch = outputDir.match(compoundImportsPrefix);
    if (compoundMatch?.index !== undefined) {
        outputDir = outputDir.substring(compoundMatch.index + compoundMatch[0].length);
    }

    if (isFontSource) {
        outputDir = "fonts";
    }

    if (isMobileGuide) {
        // Specific handling for the mobile guide assets, as they live alongside the page sources.
        outputDir = mobileGuideAssetsPath;
    }

    if (isKaTeX) {
        // Add a clearly named directory segment, rather than leaving the KaTeX
        // assets loose in each asset type directory.
        outputDir = path.join(outputDir, "KaTeX");
    }

    // Anything else outside the directories above would be written outside the output directory
    if (path.isAbsolute(outputDir)) return name;

    // Always use forward slashes, since the path is placed directly into things like CSS files
    return path.join(outputDir, name).replace(/\\/g, "/");
}

export default defineConfig(({ command, mode }) => {
    // `command` is "build" for `pnpm build` (called to build prod, nightly and develop.element.io)
    // and "serve" for `pnpm start` (called by developers, runs the dev server).
    // process.env.CI_PACKAGE is set when pnpm build is called from scripts/ci_package.sh
    //      (called to build nightly and develop.element.io)
    // `mode` is "analyse" for `pnpm analyse:bundles`, which reports what the bundles are made of
    const devMode = command === "serve";
    const enableMinification = !devMode && !process.env.CI_PACKAGE;

    // Where the build is served from, for the absolute URL of `OG_IMAGE`. Builds which do not say are given
    // app.element.io, which serves it for every version.
    const baseUri = new URL(process.env.BASE_URI || "https://app.element.io/").href.replace(/\/?$/, "/");

    let VERSION = process.env.VERSION;
    if (!VERSION) {
        VERSION = pkgJson.version;
        if (devMode) {
            VERSION += "-dev";
        }
    }

    // Resolve the js-sdk early, so we don't have to do it over and over. We resolve its package.json
    // instead of the src directory, so we don't have to rely on an index.js or similar file existing.
    const jsSdkRoot = getPackageRoot("matrix-js-sdk");
    const jsSdkPackage: { dependencies?: Record<string, string> } = JSON.parse(
        fs.readFileSync(path.join(jsSdkRoot, "package.json"), "utf-8"),
    );

    const alias: AliasOptions = [
        // The js-sdk uses the `events` polyfill, which it may not be able to find on its own when linked
        { find: /^events$/, replacement: fileURLToPath(import.meta.resolve("events/")) },
        // The Element Call component (an ES module built by element-call) imports matrix-js-sdk by
        // its package entry and `lib/*` build outputs; point those at the same `src/*` modules the
        // rest of Element Web uses, or we end up with two copies of the SDK (and MatrixRTC sessions
        // that Element Web does not recognise). Order matters: these must come before the prefix alias.
        { find: /^matrix-js-sdk$/, replacement: path.join(jsSdkRoot, "src", "matrix.ts") },
        { find: /^matrix-js-sdk\/lib\//, replacement: path.join(jsSdkRoot, "src") + "/" },
        // Same goes for js/react-sdk - we don't need two copies.
        { find: /^matrix-js-sdk\//, replacement: jsSdkRoot + "/" },
    ];

    // Values baked into the app at build time
    const define = {
        // The app knows its version immediately; see also `versionFile`
        "process.env.VERSION": JSON.stringify(VERSION),
        "process.env.NODE_ENV": JSON.stringify(devMode ? "development" : "production"),
        ...sharedDefine,
    };

    const css: CSSOptions = {
        postcss: {
            // For `//` comments
            parser: postcssScss,
            plugins: [
                // Vite inlines `@import`s first, with its own copy of postcss-import.
                //
                // Plain CSS (from our dependencies, mostly) only goes through the plugins which
                // transpile it to the right browser support (prefixes, etc). The others make no
                // sense for it, and have caused all kinds of nasty problems with it in the past.
                forPcssOnly(postcssMixins()),
                postcssSimpleVars(),
                forPcssOnly(postcssNested()),
                postcssHexrgba(),

                // It's important that this plugin is last otherwise we end
                // up with broken CSS.
                postcssPresetEnv({ stage: 3, browsers: "last 2 versions" }),
            ],
        },
    };

    // The app's pages, from their templates in src/. These are EJS, so can `include()` other files, by their path
    // from the top of the project, such as an SVG to inline. The dev server also serves the usercontent pages as they
    // are; the build makes those itself, see `usercontentPage`.
    const pages: Page[] = [
        { name: "index", template: "src/vector/index.html" },
        { name: "jitsi", template: "src/vector/jitsi/index.html" },
        { name: "mobile_guide", filename: "mobile_guide/index.html", template: "src/vector/mobile_guide/index.html" },
        ...(devMode
            ? Object.entries(usercontentPages).map(([name, { page, template }]) => ({
                  name,
                  filename: page,
                  template,
              }))
            : []),
    ];

    // Plugins for compiling our source, which the workers need fresh instances of
    const compilePlugins = (): PluginOption[] => [
        svgr({
            svgrOptions: {
                ...svgrOptions,
                // Only for the build: the tests' snapshots show the SVGs as they are
                plugins: ["@svgr/plugin-svgo", "@svgr/plugin-jsx"],
                svgoConfig: {
                    plugins: [
                        {
                            name: "preset-default",
                            params: {
                                overrides: {
                                    removeViewBox: false,
                                },
                            },
                        },
                        // generates a viewbox if missing
                        { name: "removeDimensions" },
                        // https://github.com/facebook/docusaurus/issues/8297
                        { name: "prefixIds" },
                    ],
                },
            },
        }),
        emojiDataWithoutSkins(),
        // Load the source maps which built JavaScript files, our dependencies' mostly, point to, so that the
        // build's own source maps lead back to the original sources. The dev server does this itself.
        { ...sourcemaps({ include: /\.[cm]?js$/ }), apply: "build" },
    ];

    // maplibre-gl, its dependencies, and our code which uses it, for the chunk groups below
    const maplibreRoot = getPackageRoot("maplibre-gl");
    const maplibrePackages = [
        "maplibre-gl",
        ...Object.keys(
            JSON.parse(fs.readFileSync(path.join(maplibreRoot, "package.json"), "utf-8")).dependencies ?? {},
        ),
    ];
    const isMapCode = (id: string): boolean =>
        maplibrePackages.some((pkg) => normalizePath(id).includes(`/node_modules/${pkg}/`)) ||
        /[\\/]src[\\/](utils[\\/]location|components[\\/]views[\\/](location|beacon))[\\/]/.test(id);

    const output: Rolldown.OutputOptions = {
        // Once a user loads one version of the app, they need to keep being served its files, so these are
        // named after their contents; see `BUNDLES_DIR`.
        entryFileNames: `${BUNDLES_DIR}/[name].[hash].js`,
        chunkFileNames: `${BUNDLES_DIR}/[name].[hash].js`,
        assetFileNames,
        hashCharacters: "hex",
        // No comments, not even licence notices: `build.license` lists the licences of what we bundle
        comments: false,
    };

    return {
        base: "./",
        // `index.html` names `OG_IMAGE` by its path in `res/`, from the top, which Vite counts as a public file, so passes
        // to `renderBuiltUrl`. We serve our static files from various places ourselves, so Vite copies none; see
        // `staticCopy`.
        publicDir: "res",
        appType: "mpa",
        define,
        css,
        dev: {
            sourcemap: { js: true, css: true },
        },
        resolve: {
            alias,
            // Use our copies of these, rather than those of linked dependencies such as the shared
            // components, otherwise we tend to get them included twice.
            dedupe: ["react", "react-dom", "@vector-im/compound-web", "matrix-widget-api"],
        },

        plugins: [
            pagesForAppOnly(
                createMpaPlugin({
                    pages,
                    verbose: false,
                    // Serve a directory's page at the directory, such as `usercontent/pdf/index.html` at
                    // `usercontent/pdf/`. Before the plugin's own rules, which find a page by its name anywhere in the
                    // path, so would serve the `usercontent` page there.
                    rewrites: [{ from: /\/$/, to: ({ parsedUrl }) => `${parsedUrl.pathname}index.html` }],
                }),
            ),
            usercontentPage(),
            serviceWorkerInDev(),
            importMaps(),

            appOnly(
                i18n({
                    stringsPath: "src/i18n/strings/",
                    additionalStringsPaths: ["../../packages/shared-components/src/i18n/strings/"],
                }),
            ),

            appOnly(versionFile(VERSION)),

            // Files we serve as they are, from the same paths in the dev server
            appOnly(
                viteStaticCopy({
                    targets: [
                        copyFile("res/apple-app-site-association"),
                        copyDir("res/.well-known", ".well-known"),
                        copyFile("res/jitsi_external_api.min.js"),
                        copyFile("res/jitsi_external_api.min.js.LICENSE.txt"),
                        copyFile("res/manifest.json"),
                        copyDir("res/themes", "themes"),
                        copyDir("res/vector-icons", "vector-icons"),
                        copyDir("res/decoder-ring", "decoder-ring"),
                        copyDir("res/media", "media"),
                        ...(fs.existsSync(path.resolve(__dirname, "config.json")) ? [copyFile("config.json")] : []),
                        // Element Call embedded widget
                        copyDir(
                            path.join(getPackageRoot("@element-hq/element-call-embedded"), "dist"),
                            "widgets/element-call",
                        ),
                        // These are the static error pages for when the javascript env is *really unsupported*
                        copyDir("src/vector/static", "static"),
                        // Mobile guide assets
                        copyDir("src/vector/mobile_guide/assets", "mobile_guide/assets"),
                    ],
                }),
            ),

            ...compilePlugins(),

            // Due to issues such as https://github.com/vector-im/element-web/issues/25277 we should retry chunk loading
            appOnly(retryDynamicImports({ maxRetries: 3, retryDelay: 500 })),

            // A report of what the bundles are made of, for `pnpm analyse:bundles`. It covers the app's own
            // chunks, not the workers or the usercontent scripts, which are built separately.
            appOnly(
                analyzer({
                    enabled: mode === "analyse",
                    analyzerMode: "static",
                    fileName: () => path.join(__dirname, "bundle-analysis.html"),
                    reportTitle: "Element Web bundles",
                }),
            ),

            // Upload to sentry if sentry env is present
            appOnly(
                sentryVitePlugin?.({
                    release: {
                        name: VERSION,
                        inject: false,
                    },
                    sourcemaps: {
                        assets: "./webapp/bundles/**",
                    },
                    errorHandler: (err) => {
                        console.warn("Sentry CLI Plugin: " + err.message);
                        console.log(`::warning title=Sentry error::${err.message}`);
                    },
                }),
            ),
        ],

        // For the app and the usercontent scripts alike
        build: {
            outDir: "webapp",
            // High quality source maps in separate .map files which include the source. This doesn't bulk up
            // the .js payload file size, which is nice for performance but also necessary to get the bundle
            // to a small enough size that sentry will accept the upload.
            sourcemap: true,
            minify: enableMinification,
            cssMinify: enableMinification,
            // Emit every asset as a file of its own, rather than inlining small ones as data URLs
            assetsInlineLimit: 0,
            reportCompressedSize: false,
            copyPublicDir: false,
            chunkSizeWarningLimit: 10_000,
            rolldownOptions: {
                plugins: [globalObjectWithoutEval()],
            },
        },

        experimental: {
            // Only `OG_IMAGE` is given an absolute URL. Everything else keeps its URL relative to the page, so that the
            // build can be served from anywhere.
            renderBuiltUrl(filename, { hostType, type }) {
                if (hostType === "html" && type === "public" && filename === OG_IMAGE) return baseUri + filename;
            },
        },

        builder: {
            async buildApp(builder) {
                // The app first, as it empties the output directory
                await builder.build(builder.environments.client);
                for (const name of [...Object.keys(usercontentPages), "serviceWorker"]) {
                    await builder.build(builder.environments[name]);
                }
            },
        },

        environments: {
            // The app
            client: {
                build: {
                    emptyOutDir: true,
                    // Chunks import each other by names which do not change, which an import map in each page maps to
                    // their files. A chunk which changes then only renames itself, rather than every chunk which
                    // imports it, as each of those would otherwise change to import it under its new name. See
                    // `importMaps`.
                    chunkImportMap: true,
                    // List the packages we bundle and their licences, rather than keeping their licence comments
                    license: { fileName: LICENSE_FILE_NAME },
                    // The pages, which `createMpaPlugin` gives as the input
                    rolldownOptions: {
                        output: {
                            ...output,
                            codeSplitting: {
                                groups: [
                                    // What each page loads before it runs, such as the app's check for the browser
                                    // features it needs. Otherwise the groups below gather it into chunks with code
                                    // for later, which the page then runs first, before it can check anything: some
                                    // of our dependencies use those features as soon as they load.
                                    { name: "initial", tags: ["$initial"], entriesAware: true, priority: 4 },

                                    // put the unhomoglyph data in its own file. It contains
                                    // magic characters which mess up line numbers in the
                                    // javascript debugger.
                                    { name: "unhomoglyph_data", test: /unhomoglyph[\\/]data\.json$/, priority: 3 },

                                    // Otherwise Rolldown gives every set of modules shared by a different set of chunks a
                                    // chunk of its own, however small: dozens of tiny files to fetch at startup. Instead,
                                    // gather the modules used by more than one chunk into one chunk for our dependencies
                                    // and one for our own code.
                                    //
                                    // Groups take the modules the ones they capture depend on, too, so leave out anything
                                    // which leads to maplibre-gl: the maps load it lazily, and it would otherwise be
                                    // fetched at startup with the rest.
                                    {
                                        name: "vendor",
                                        test: (id) => /[\\/]node_modules[\\/]/.test(id) && !isMapCode(id),
                                        minShareCount: 2,
                                        priority: 2,
                                    },
                                    {
                                        name: "shared",
                                        test: (id) => /[\\/]src[\\/]/.test(id) && !isMapCode(id),
                                        minShareCount: 2,
                                        priority: 1,
                                    },
                                ],
                            },
                        },
                    },
                },
            },
            // The service worker; see `SERVICE_WORKER_ENTRY`. The dev server serves it as it is.
            ...(devMode
                ? {}
                : {
                      serviceWorker: {
                          consumer: "client" as const,
                          build: {
                              emptyOutDir: false,
                              license: { fileName: "sw.licenses.json" },
                              rolldownOptions: {
                                  input: { sw: path.resolve(__dirname, SERVICE_WORKER_ENTRY) },
                                  output: {
                                      ...output,
                                      // It controls the pages under the directory it is served from
                                      entryFileNames: "sw.js",
                                      codeSplitting: false,
                                  },
                              },
                          },
                      },
                  }),
            // The usercontent scripts, as single classic scripts; see `usercontentPages`. The dev server
            // serves them as they are.
            ...Object.fromEntries(
                Object.entries(devMode ? {} : usercontentPages).map(([name, { entry, script }]) => [
                    name,
                    {
                        consumer: "client" as const,
                        build: {
                            emptyOutDir: false,
                            license: { fileName: `${script}.licenses.json` },
                            lib: {
                                entry: path.resolve(__dirname, entry),
                                formats: ["iife" as const],
                                // Only used for exports, which these scripts have none of
                                name: "ElementUsercontent",
                                fileName: () => `${BUNDLES_DIR}/${script}.[hash].js`,
                                cssFileName: script,
                            },
                            rolldownOptions: {
                                output: { assetFileNames, hashCharacters: "hex" as const, comments: false },
                                onwarn(
                                    warning: Rolldown.RolldownLog,
                                    defaultHandler: (warning: Rolldown.RolldownLog) => void,
                                ) {
                                    // pdf.js reads `import.meta.url` on a path only taken under Node, which these
                                    // scripts never run in
                                    if (warning.code === "EMPTY_IMPORT_META") return;
                                    defaultHandler(warning);
                                },
                            },
                        },
                    },
                ]),
            ),
        },

        worker: {
            // Module workers, so that they can load chunks
            format: "es",
            plugins: compilePlugins,
            rolldownOptions: { output },
        },

        legacy: {
            // The dev server otherwise imports the default export of a CommonJS module as Node does (its whole
            // `module.exports`), whereas the production build, like webpack before it, honours `__esModule`
            // and gives its `default`. Such as `bloom-filters/dist/bloom/scalable-bloom-filter`.
            inconsistentCjsInterop: true,
        },

        optimizeDeps: {
            // Where to look for dependencies to pre-bundle: the pages, and the service worker. Vite would
            // otherwise look in every page in the project, the tests' included.
            entries: [
                "src/vector/index.html",
                "src/vector/jitsi/index.html",
                "src/vector/mobile_guide/index.html",
                "src/usercontent/**/*.html",
                SERVICE_WORKER_ENTRY,
            ],
            exclude: [
                // We use the source of the js-sdk; see the aliases above.
                "matrix-js-sdk",
                // These locate their WASM and other files relative to `import.meta.url`, which pre-bundling
                // breaks. Element Call's imports of the js-sdk must also resolve to the modules ours do.
                "@matrix-org/matrix-sdk-crypto-wasm",
                "@element-hq/element-call-component",
            ],
            // As the js-sdk is not pre-bundled, pre-bundle its dependencies up front rather than as they are found
            include: Object.keys(jsSdkPackage.dependencies ?? {})
                .filter((dep) => !["@babel/runtime", "@matrix-org/matrix-sdk-crypto-wasm"].includes(dep))
                .map((dep) => `matrix-js-sdk > ${dep}`),
            rolldownOptions: {
                plugins: [emojiDataWithoutSkins(), globalObjectWithoutEval()],
            },
        },

        server: {
            port: 8080,
            strictPort: true,
            // Disable host check
            allowedHosts: true,
            // The usercontent iframes have an opaque origin, so their requests for fonts are cross-origin
            cors: true,
            fs: {
                // The js-sdk may be linked from outside the workspace
                allow: [searchForWorkspaceRoot(__dirname), jsSdkRoot],
            },
        },
    };
});
