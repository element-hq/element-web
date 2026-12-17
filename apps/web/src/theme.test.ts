/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import SettingsStore from "./settings/SettingsStore";
import { FontWatcher } from "./settings/watchers/FontWatcher";
import { enumerateThemes, getOrderedThemes, getThemeStylesheetUrl, setTheme } from "./theme";

describe("theme", () => {
    beforeAll(() => {
        // The stylesheet of each theme, as index.html lists them
        const template = document.createElement("template");
        template.id = "mx_theme_stylesheets";
        for (const theme of ["light", "dark", "light-high-contrast", "light-custom", "dark-custom"]) {
            const link = document.createElement("link");
            link.rel = "stylesheet";
            link.dataset.mxTheme = theme;
            link.setAttribute("href", `bundles/abc/theme-${theme}.css`);
            template.content.append(link);
        }
        document.head.append(template);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe("getThemeStylesheetUrl", () => {
        it("gives the URL of a theme's stylesheet, without adding it to the page", () => {
            expect(getThemeStylesheetUrl("dark")).toBe(new URL("bundles/abc/theme-dark.css", document.baseURI).href);
            expect(document.querySelector('link[data-mx-theme="dark"]')).toBeNull();
        });

        it("gives nothing for an unknown theme", () => {
            expect(getThemeStylesheetUrl("sepia")).toBeUndefined();
        });
    });

    describe("setTheme", () => {
        let spyClassList: ReturnType<typeof vi.spyOn>;

        /** The stylesheet `setTheme` added to the page for a theme. */
        const stylesheetOf = (theme: string): HTMLLinkElement =>
            document.querySelector<HTMLLinkElement>(`link[data-mx-theme="${theme}"]`)!;

        /** Sets a theme, then has its stylesheet finish loading. */
        async function setThemeAndLoad(theme: string, stylesheet = theme): Promise<void> {
            const promise = setTheme(theme);
            stylesheetOf(stylesheet).onload!({} as Event);
            await promise;
        }

        /** The custom theme stylesheets `setTheme` added to the page. */
        const customThemeStyles = (spy: { mock: { calls: unknown[][] } }): HTMLStyleElement[] =>
            spy.mock.calls.map(([node]) => node).filter((node) => node instanceof HTMLStyleElement);

        beforeAll(() => {
            const meta = document.createElement("meta");
            meta.name = "theme-color";
            document.head.appendChild(meta);
        });

        beforeEach(() => {
            vi.spyOn(document.body, "style", "get").mockReturnValue([] as any);
            spyClassList = vi.spyOn(document.body.classList, "add");
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it("adds the theme's stylesheet to the page, and switches to it once it has loaded", async () => {
            await setThemeAndLoad("dark");
            await setThemeAndLoad("light");

            expect(stylesheetOf("light").disabled).toBe(false);
            expect(stylesheetOf("dark").disabled).toBe(true);
            expect(spyClassList).toHaveBeenCalledWith("cpd-theme-light");
        });

        it("adds each theme's stylesheet only once", async () => {
            await setThemeAndLoad("light");
            await setThemeAndLoad("dark");
            await setThemeAndLoad("light");

            expect(document.querySelectorAll('link[data-mx-theme="light"]')).toHaveLength(1);
        });

        it("should switch to dark", async () => {
            await setThemeAndLoad("dark");

            expect(spyClassList).toHaveBeenCalledWith("cpd-theme-dark");
        });

        it("rejects an unknown theme", async () => {
            await expect(setTheme("sepia")).rejects.toThrow("Unknown theme sepia");
        });

        it("should reject promise on onerror call", () => {
            const promise = setTheme("light");
            stylesheetOf("light").onerror!("call onerror");
            return expect(promise).rejects.toBe("call onerror");
        });

        it("should switch theme if CSS are preloaded", async () => {
            vi.spyOn(document, "styleSheets", "get").mockImplementation(
                () => [...document.querySelectorAll<HTMLLinkElement>("link[data-mx-theme]")] as any,
            );
            await setThemeAndLoad("dark");

            await setTheme("light");

            expect(stylesheetOf("light").disabled).toBe(false);
            expect(stylesheetOf("dark").disabled).toBe(true);
        });

        it("should switch theme if CSS is loaded during pooling", async () => {
            await setThemeAndLoad("dark");
            vi.useFakeTimers();
            const promise = setTheme("light");
            vi.spyOn(document, "styleSheets", "get").mockReturnValue([stylesheetOf("light")] as any);
            vi.advanceTimersByTime(200);
            await promise;

            expect(stylesheetOf("light").disabled).toBe(false);
            expect(stylesheetOf("dark").disabled).toBe(true);
        });

        it("should keep waiting for a stylesheet which is slow to load", async () => {
            await setThemeAndLoad("dark");
            vi.useFakeTimers();
            const onSettled = vi.fn();
            const prom = setTheme("light").then(onSettled, onSettled);

            // Still loading after a minute: neither switched nor given up
            await vi.advanceTimersByTimeAsync(60 * 1000);
            expect(onSettled).not.toHaveBeenCalled();

            // The stylesheet finishes loading
            vi.spyOn(document, "styleSheets", "get").mockReturnValue([stylesheetOf("light")] as any);
            await vi.advanceTimersByTimeAsync(200);
            await prom;

            expect(stylesheetOf("light").disabled).toBe(false);
            expect(stylesheetOf("dark").disabled).toBe(true);
        });

        it("applies a custom Compound theme", async () => {
            vi.spyOn(SettingsStore, "getValue").mockReturnValue([
                {
                    name: "blue",
                    compound: {
                        "--cpd-color-icon-accent-tertiary": "var(--cpd-color-blue-800)",
                        "--cpd-color-text-action-accent": "var(--cpd-color-blue-900)",
                    },
                },
            ]);

            const spy = vi.spyOn(document.head, "appendChild");
            await setThemeAndLoad("custom-blue", "light-custom");
            const styles = customThemeStyles(spy);
            expect(styles).toHaveLength(1);
            expect(styles[0].textContent).toMatchSnapshot();
        });

        it("does not give custom theme style sheets a title", async () => {
            vi.spyOn(SettingsStore, "getValue").mockReturnValue([
                {
                    name: "blue",
                    fonts: {
                        faces: [
                            {
                                "font-family": "Blue",
                                "src": [{ url: "https://example.org/blue.woff2", format: "woff2" }],
                            },
                        ],
                    },
                    compound: {
                        "--cpd-color-text-action-accent": "var(--cpd-color-blue-900)",
                    },
                },
            ] as any);

            const spy = vi.spyOn(document.head, "appendChild");
            await setThemeAndLoad("custom-blue", "light-custom");
            const styles = customThemeStyles(spy);
            expect(styles).toHaveLength(2);
            for (const style of styles) {
                expect(style.hasAttribute("title")).toBe(false);
            }
        });

        it("should handle 4-char rgba hex strings", async () => {
            vi.spyOn(SettingsStore, "getValue").mockReturnValue([
                {
                    name: "blue",
                    colors: {
                        "sidebar-color": "#abcd",
                    },
                },
            ]);

            const spy = vi.fn();
            vi.spyOn(document.body, "style", "get").mockReturnValue({
                setProperty: spy,
            } as any);
            await setThemeAndLoad("custom-blue", "light-custom");
            expect(spy).toHaveBeenCalledWith("--sidebar-color", "#abcd");
            expect(spy).toHaveBeenCalledWith("--sidebar-color-0pct", "#aabbcc00");
            expect(spy).toHaveBeenCalledWith("--sidebar-color-15pct", "#aabbcc21");
            expect(spy).toHaveBeenCalledWith("--sidebar-color-50pct", "#aabbcc6f");
        });

        it("should handle 6-char rgb hex strings", async () => {
            vi.spyOn(SettingsStore, "getValue").mockReturnValue([
                {
                    name: "blue",
                    colors: {
                        "sidebar-color": "#abcdef",
                    },
                },
            ]);

            const spy = vi.fn();
            vi.spyOn(document.body, "style", "get").mockReturnValue({
                setProperty: spy,
            } as any);
            await setThemeAndLoad("custom-blue", "light-custom");
            expect(spy).toHaveBeenCalledWith("--sidebar-color", "#abcdef");
            expect(spy).toHaveBeenCalledWith("--sidebar-color-0pct", "#abcdef00");
            expect(spy).toHaveBeenCalledWith("--sidebar-color-15pct", "#abcdef26");
            expect(spy).toHaveBeenCalledWith("--sidebar-color-50pct", "#abcdef80");
        });
    });

    describe("enumerateThemes", () => {
        it("should return a list of themes", () => {
            vi.spyOn(SettingsStore, "getValue").mockReturnValue([{ name: "pink" }]);
            expect(enumerateThemes()).toEqual({
                "light": "Light",
                "light-high-contrast": "Light high contrast",
                "dark": "Dark",
                "custom-pink": "pink",
            });
        });

        it("should be robust to malformed custom_themes values", () => {
            vi.spyOn(SettingsStore, "getValue").mockReturnValue([23] as any);
            expect(enumerateThemes()).toEqual({
                "light": "Light",
                "light-high-contrast": "Light high contrast",
                "dark": "Dark",
            });
        });
    });

    describe("getOrderedThemes", () => {
        it("should return a list of themes in the correct order", () => {
            vi.spyOn(SettingsStore, "getValue").mockReturnValue([{ name: "Zebra Striped" }, { name: "Apple Green" }]);
            expect(getOrderedThemes()).toEqual([
                { id: "light", name: "Light" },
                { id: "dark", name: "Dark" },
                { id: "custom-Apple Green", name: "Apple Green" },
                { id: "custom-Zebra Striped", name: "Zebra Striped" },
            ]);
        });
    });

    describe("clearCustomTheme", () => {
        beforeEach(() => {
            // Reset document state
            document.body.style.cssText = "";
            document.head.querySelectorAll("style[data-mx-custom-theme]").forEach((el) => el.remove());
        });

        it("should not remove font family custom properties", async () => {
            const removePropertySpy = vi.fn();
            const styleObject = {
                0: FontWatcher.FONT_FAMILY_CUSTOM_PROPERTY,
                1: FontWatcher.EMOJI_FONT_FAMILY_CUSTOM_PROPERTY,
                2: "--custom-color",
                length: 3,
                removeProperty: removePropertySpy,
            };
            vi.spyOn(document.body, "style", "get").mockReturnValue(styleObject as any);

            // Trigger clearCustomTheme via setTheme
            const promise = setTheme("light");
            document.querySelector<HTMLLinkElement>('link[data-mx-theme="light"]')!.onload!({} as Event);
            await promise;

            // Check that font properties were NOT removed
            expect(removePropertySpy).not.toHaveBeenCalledWith(FontWatcher.FONT_FAMILY_CUSTOM_PROPERTY);
            expect(removePropertySpy).not.toHaveBeenCalledWith(FontWatcher.EMOJI_FONT_FAMILY_CUSTOM_PROPERTY);
            // But custom color should be removed
            expect(removePropertySpy).toHaveBeenCalledWith("--custom-color");
        });
    });
});
