/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach } from "vitest";
import { ClientEvent, MatrixEvent } from "matrix-js-sdk/src/matrix";
import { stubClient } from "test-utils";

import AccountSettingsHandler from "./AccountSettingsHandler.ts";
import { WatchManager } from "../WatchManager.ts";

describe("AccountSettingsHandler", () => {
    const watchManager = new WatchManager();
    const handler = new AccountSettingsHandler(watchManager);

    beforeEach(stubClient);

    it("should notify watchers of recent_emoji on account data update", async () => {
        const fn = vi.fn();
        handler.watchers.watchSetting("recent_emoji", null, fn);

        const ev = new MatrixEvent({
            type: "io.element.recent_emoji",
            content: {
                recent_emoji: [["🤒", 1]],
            },
        });
        vi.mocked(handler.client.getAccountData).mockImplementation((eventType) =>
            eventType === "io.element.recent_emoji" ? ev : undefined,
        );
        handler.client.emit(ClientEvent.AccountData, ev);

        expect(fn).toHaveBeenCalledWith(null, "account", [{ emoji: "🤒", total: 1 }]);
    });

    it("should notify watchers of breadcrumb_rooms on account data update", async () => {
        const fn = vi.fn();
        handler.watchers.watchSetting("breadcrumb_rooms", null, fn);

        const ev = new MatrixEvent({
            type: "im.vector.setting.breadcrumbs",
            content: { recent_rooms: ["!room:server"] },
        });
        handler.client.emit(ClientEvent.AccountData, ev);

        expect(fn).toHaveBeenCalledWith(null, "account", ["!room:server"]);
    });

    it("should read breadcrumb_rooms from account data", () => {
        const ev = new MatrixEvent({
            type: "im.vector.setting.breadcrumbs",
            content: { recent_rooms: ["!room:server"] },
        });
        vi.mocked(handler.client.getAccountData).mockImplementation((eventType) =>
            eventType === "im.vector.setting.breadcrumbs" ? ev : undefined,
        );

        expect(handler.getValue("breadcrumb_rooms", "")).toEqual(["!room:server"]);
    });

    it("should default breadcrumb_rooms to an empty list", () => {
        vi.mocked(handler.client.getAccountData).mockReturnValue(undefined);

        expect(handler.getValue("breadcrumb_rooms", "")).toEqual([]);
    });

    it("should write value to account data correctly", async () => {
        void handler.setValue("pseudonymousAnalyticsOptIn", null, true);

        expect(handler.client.setAccountData).toHaveBeenCalledWith("im.vector.analytics", {
            pseudonymousAnalyticsOptIn: true,
        });
    });
});
