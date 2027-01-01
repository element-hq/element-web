/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { CustomComponentsApi } from "./customComponentApi";

describe("CustomComponentsApi", () => {
    describe("renderUserNameDecoration", () => {
        it("should render nothing when no renderer is registered", () => {
            expect(new CustomComponentsApi().renderUserNameDecoration("@alice:server")).toBeNull();
        });

        it("should render the registered decoration for the user", () => {
            const api = new CustomComponentsApi();
            const decoration = createElement("span", null, "Guest");
            const renderer = vi.fn().mockReturnValue(decoration);
            api.registerUserNameDecoration(renderer);

            expect(api.renderUserNameDecoration("@alice:server")).toBe(decoration);
            expect(renderer).toHaveBeenCalledWith({ userId: "@alice:server" });
        });

        it("should render nothing when the renderer throws", () => {
            const api = new CustomComponentsApi();
            api.registerUserNameDecoration(() => {
                throw new Error("boom");
            });

            expect(api.renderUserNameDecoration("@alice:server")).toBeNull();
        });
    });

    describe("renderMessageComposer", () => {
        const props = { roomId: "!room:server" };
        const original = createElement("div", null, "Original composer");

        it("should render the original composer when no renderer is registered", () => {
            const originalComponent = vi.fn().mockReturnValue(original);

            expect(new CustomComponentsApi().renderMessageComposer(props, originalComponent)).toBe(original);
            expect(originalComponent).toHaveBeenCalledWith(props);
        });

        it("should render the registered composer", () => {
            const api = new CustomComponentsApi();
            const custom = createElement("div", null, "Custom composer");
            const renderer = vi.fn().mockReturnValue(custom);
            const originalComponent = vi.fn().mockReturnValue(original);
            api.registerMessageComposerComponent(renderer);

            expect(api.renderMessageComposer(props, originalComponent)).toBe(custom);
            expect(renderer).toHaveBeenCalledWith(props, originalComponent);
        });

        it("should render the original composer when the renderer throws", () => {
            const api = new CustomComponentsApi();
            api.registerMessageComposerComponent(() => {
                throw new Error("boom");
            });

            expect(api.renderMessageComposer(props, () => original)).toBe(original);
        });

        it("should not allow a second renderer to be registered", () => {
            const api = new CustomComponentsApi();
            api.registerMessageComposerComponent((props, originalComponent) => originalComponent(props));

            expect(() =>
                api.registerMessageComposerComponent((props, originalComponent) => originalComponent(props)),
            ).toThrow("A message composer renderer has already been registered");
        });
    });
});
