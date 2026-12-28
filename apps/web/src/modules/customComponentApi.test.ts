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
});
