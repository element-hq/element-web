/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, afterEach, beforeEach } from "vitest";

import DesktopUnsupportedController from "./DesktopUnsupportedController";
import { SettingLevel } from "../SettingLevel";
import SdkConfig from "../../SdkConfig";

describe("DesktopUnsupportedController", () => {
    beforeEach(() => {
        SdkConfig.add({ brand: "BrandedClient" });
    });

    afterEach(() => {
        window.electron = undefined;
        SdkConfig.reset();
    });

    describe("in Element Web", () => {
        it("does not override the value", () => {
            const controller = new DesktopUnsupportedController();
            expect(controller.getValueOverride(SettingLevel.DEVICE, null, true, SettingLevel.DEVICE)).toBeNull();
        });

        it("does not disable the setting", () => {
            expect(new DesktopUnsupportedController().settingDisabled).toBe(false);
        });
    });

    describe("in Element Desktop", () => {
        beforeEach(() => {
            window.electron = {} as Electron;
        });

        it("forces the value to false by default", () => {
            const controller = new DesktopUnsupportedController();
            expect(controller.getValueOverride(SettingLevel.DEVICE, null, true, SettingLevel.DEVICE)).toBe(false);
        });

        it("forces the given value", () => {
            const controller = new DesktopUnsupportedController(true);
            expect(controller.getValueOverride(SettingLevel.DEVICE, null, false, SettingLevel.DEVICE)).toBe(true);
        });

        it("disables the setting with the reason", () => {
            expect(new DesktopUnsupportedController().settingDisabled).toBe(
                "Not available in BrandedClient Desktop yet.",
            );
        });
    });
});
