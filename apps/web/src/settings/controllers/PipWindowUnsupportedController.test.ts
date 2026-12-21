/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, afterEach, vi } from "vitest";
import { mockPlatformPeg, unmockPlatformPeg } from "test-utils";

import PipWindowUnsupportedController from "./PipWindowUnsupportedController";
import { SettingLevel } from "../SettingLevel";
import PlatformPeg from "../../PlatformPeg";

describe("PipWindowUnsupportedController", () => {
    afterEach(() => {
        unmockPlatformPeg();
    });

    it("leaves the setting alone where the platform can open the window", () => {
        mockPlatformPeg({ supportsPipWindow: () => true });
        const controller = new PipWindowUnsupportedController();

        expect(controller.getValueOverride(SettingLevel.DEVICE, null, true, SettingLevel.DEVICE)).toBeNull();
        expect(controller.settingDisabled).toBe(false);
    });

    it("keeps the setting off, with the reason, where the platform cannot", () => {
        mockPlatformPeg({ supportsPipWindow: () => false });
        const controller = new PipWindowUnsupportedController();

        expect(controller.getValueOverride(SettingLevel.DEVICE, null, true, SettingLevel.DEVICE)).toBe(false);
        expect(controller.settingDisabled).toBe("Not supported by this browser.");
    });

    it("keeps the setting off while there is no platform", () => {
        vi.spyOn(PlatformPeg, "get").mockReturnValue(null);
        const controller = new PipWindowUnsupportedController();

        expect(controller.getValueOverride(SettingLevel.DEVICE, null, true, SettingLevel.DEVICE)).toBe(false);
    });
});
