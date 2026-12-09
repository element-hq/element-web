/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import dotenv from "dotenv";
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
import { analyzer } from "vite-bundle-analyzer";
import { viteStaticCopy, type Target } from "vite-plugin-static-copy";
import type { AcceptedPlugin, Plugin as PostcssPlugin } from "postcss";
import postcssScss from "postcss-scss";
import postcssSimpleVars from "postcss-simple-vars";
import postcssHexrgba from "postcss-hexrgba";
import postcssPresetEnv from "postcss-preset-env";
import postcssMixins from "postcss-mixins";
import postcssNested from "postcss-nested";

import pkgJson from "./package.json" with { type: "json" };
import { parseEmojiDataWithoutSkins } from "./emojiData.ts";
import { sharedDefine, svgrOptions } from "./vite/shared.ts";
import { htmlPages } from "./vite/htmlPages.ts";
import { classicScripts } from "./vite/classicScripts.ts";
import { i18n } from "./vite/i18n.ts";
import { bundleHash, BUNDLE_DIR_PLACEHOLDER } from "./vite/bundleHash.ts";
import { removeDataTestId } from "./vite/removeDataTestId.ts";
import { retryDynamicImports } from "./vite/retryDynamicImports.ts";
import sourcemaps from "rollup-plugin-sourcemaps2";
import type { sentryVitePlugin as sentryVitePluginType } from "@sentry/vite-plugin";

// Environment variables
// RIOT_OG_IMAGE_URL: specifies the URL to the image which should be used for the opengraph logo.
// CSP_EXTRA_SOURCE: specifies a URL which should be appended to each CSP directive which uses 'self',
//   this can be helpful if your deployment has redirects for old bundles, such as develop.element.io.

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
let ogImageUrl = process.env.RIOT_OG_IMAGE_URL;
if (!ogImageUrl) ogImageUrl = "https://app.element.io/themes/element/img/logos/opengraph.png";

/** Where the build lists the packages it bundles and their licences. */
const LICENSE_FILE_NAME = "licenses.json";

const cssThemes = {
    // CSS themes
    "theme-legacy-light": "res/themes/legacy-light/css/legacy-light.pcss",
    "theme-legacy-dark": "res/themes/legacy-dark/css/legacy-dark.pcss",
    "theme-light": "res/themes/light/css/light.pcss",
    "theme-light-high-contrast": "res/themes/light-high-contrast/css/light-high-contrast.pcss",
    "theme-dark": "res/themes/dark/css/dark.pcss",
    "theme-light-custom": "res/themes/light-custom/css/light-custom.pcss",
    "theme-dark-custom": "res/themes/dark-custom/css/dark-custom.pcss",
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
 * Where to put the assets the build emits, such as images and fonts.
 *
 * Merges assets found via CSS and imports into a single tree, while also preserving directories under
 * e.g. `res` or similar, such as `img/[name].[hash:7][extname]`.
 */
function assetFileNames({ names, originalFileNames }: Rolldown.PreRenderedAsset): string {
    if (names[0]?.endsWith(".css")) return `${BUNDLE_DIR_PLACEHOLDER}/[name][extname]`;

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
        // The decoder worker fetches its WASM by this name, so it must not be hashed
        if (fileName === "decoderWorker.min.wasm") return "decoderWorker.min.wasm";
    }

    // Such as the crypto WASM: a part of the build, rather than an asset of its own
    if (resourcePath.endsWith(".wasm")) return `${BUNDLE_DIR_PLACEHOLDER}/${name}`;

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

    // Plugins for compiling our source, which the classic scripts and workers need fresh instances of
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
        enableMinification && removeDataTestId(path.join(__dirname, "src")),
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
        // There are a lot of assets that need to be kept in sync with each other (once a user loads one
        // version of the app, they need to keep being served assets for that version), so we put as many
        // as possible of them into a build-specific directory. See `bundleHash`.
        entryFileNames: `${BUNDLE_DIR_PLACEHOLDER}/[name].js`,
        chunkFileNames: `${BUNDLE_DIR_PLACEHOLDER}/[name].js`,
        assetFileNames,
        hashCharacters: "hex",
        // No comments, not even licence notices: `build.license` lists the licences of what we bundle
        comments: false,
    };

    return {
        base: "./",
        // We serve our static files from various places; see `staticCopy`
        publicDir: false,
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
            htmlPages({
                pages: {
                    // This is the app's main entry point.
                    "index.html": "src/vector/index.html",
                    // This is the jitsi widget wrapper (embedded, so isolated stack)
                    "jitsi.html": "src/vector/jitsi/index.html",
                    // This is the mobile guide's entry point (separate for faster mobile loading)
                    "mobile_guide/index.html": "src/vector/mobile_guide/index.html",
                },
                variables: {
                    OG_IMAGE_URL: ogImageUrl,
                    CSP_EXTRA_SOURCE: process.env.CSP_EXTRA_SOURCE ?? "",
                },
                themesPage: "index.html",
                themes: cssThemes,
                // The fonts the welcome screen uses
                preloadFonts: /^fonts\/inter-latin-(400|600)-normal\.[0-9a-f]+\.woff2$/,
            }),

            classicScripts({
                scripts: [
                    {
                        entry: "src/serviceworker/index.ts",
                        fileName: "sw.js", // update WebPlatform if this changes
                    },
                    // This is the usercontent sandbox's entry point (separate for iframing)
                    {
                        entry: "src/usercontent/index.ts",
                        fileName: `${BUNDLE_DIR_PLACEHOLDER}/usercontent.js`,
                        cssName: "usercontent",
                        page: { template: "src/usercontent/index.html", fileName: "usercontent/index.html" },
                    },
                    // This is the PDF viewer's usercontent target (see docs/usercontent.md)
                    {
                        entry: "src/usercontent/pdf/index.ts",
                        fileName: `${BUNDLE_DIR_PLACEHOLDER}/usercontent-pdf.js`,
                        cssName: "usercontent-pdf",
                        page: { template: "src/usercontent/pdf/index.html", fileName: "usercontent/pdf/index.html" },
                    },
                ],
                licenseFileName: LICENSE_FILE_NAME,
                config: () => ({
                    define,
                    css,
                    resolve: { alias, dedupe: ["react", "react-dom", "@vector-im/compound-web", "matrix-widget-api"] },
                    plugins: compilePlugins(),
                    build: {
                        minify: enableMinification,
                        cssMinify: enableMinification,
                        assetsInlineLimit: 0,
                        rolldownOptions: {
                            output: { assetFileNames, hashCharacters: "hex", comments: output.comments },
                        },
                    },
                }),
            }),

            i18n({
                stringsPath: "src/i18n/strings/",
                additionalStringsPaths: ["../../packages/shared-components/src/i18n/strings/"],
            }),

            versionFile(VERSION),

            // Files we serve as they are, from the same paths in the dev server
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

            ...compilePlugins(),

            // Due to issues such as https://github.com/vector-im/element-web/issues/25277 we should retry chunk loading
            retryDynamicImports({ maxRetries: 3, retryDelay: 500 }),

            bundleHash(),

            // A report of what the bundles are made of, for `pnpm analyse:bundles`. It covers the app's own
            // chunks, not the workers or the classic scripts, which are built separately.
            analyzer({
                enabled: mode === "analyse",
                analyzerMode: "static",
                fileName: () => path.join(__dirname, "bundle-analysis.html"),
                reportTitle: "Element Web bundles",
            }),

            // Upload to sentry if sentry env is present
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
        ],

        build: {
            outDir: "webapp",
            emptyOutDir: true,
            // High quality source maps in separate .map files which include the source. This doesn't bulk up
            // the .js payload file size, which is nice for performance but also necessary to get the bundle
            // to a small enough size that sentry will accept the upload.
            sourcemap: true,
            minify: enableMinification,
            cssMinify: enableMinification,
            // List the packages we bundle and their licences, rather than keeping their licence comments.
            // JSON, so that `classicScripts` can add those of the scripts it builds separately.
            license: { fileName: LICENSE_FILE_NAME },
            // Emit every asset as a file of its own, rather than inlining small ones as data URLs
            assetsInlineLimit: 0,
            reportCompressedSize: false,
            chunkSizeWarningLimit: 10_000,
            rolldownOptions: {
                input: {
                    bundle: path.resolve(__dirname, "index.html"),
                    jitsi: path.resolve(__dirname, "jitsi.html"),
                    mobileguide: path.resolve(__dirname, "mobile_guide/index.html"),
                    ...Object.fromEntries(
                        Object.entries(cssThemes).map(([name, file]) => [name, path.resolve(__dirname, file)]),
                    ),
                },
                output: {
                    ...output,
                    // Vite takes chunks with `-legacy` in their file name for those of @vitejs/plugin-legacy, and
                    // builds no CSS for them, which would leave out the legacy themes. The JS file of a CSS entry is
                    // never written, so it does not matter what it is called.
                    entryFileNames: ({ name }) =>
                        `${BUNDLE_DIR_PLACEHOLDER}/${name.replaceAll("-legacy", "_legacy")}.js`,
                    codeSplitting: {
                        groups: [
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
            // Where to look for dependencies to pre-bundle: the pages are not on disk for Vite to find
            entries: ["src/vector/index.ts", "src/vector/jitsi/index.ts", "src/vector/mobile_guide/index.ts"],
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
                plugins: [emojiDataWithoutSkins()],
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
