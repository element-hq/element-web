/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, afterEach, beforeEach } from "vitest";

import DesktopUnsupportedController from "./DesktopUnsupportedController";
import { SettingLevel } from "../SettingLevel";
import SettingsStore from "../SettingsStore";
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

    describe("on feature_element_call_document_pip", () => {
        afterEach(async () => {
            await SettingsStore.setValue("feature_element_call_document_pip", null, SettingLevel.DEVICE, null);
            await SettingsStore.setValue("feature_element_call_react", null, SettingLevel.DEVICE, null);
        });

        it("keeps the flag off and explains why in Element Desktop", async () => {
            await SettingsStore.setValue("feature_element_call_react", null, SettingLevel.DEVICE, true);
            await SettingsStore.setValue("feature_element_call_document_pip", null, SettingLevel.DEVICE, true);
            window.electron = {} as Electron;

            expect(SettingsStore.getValue("feature_element_call_document_pip")).toBe(false);
            expect(SettingsStore.canSetValue("feature_element_call_document_pip", null, SettingLevel.DEVICE)).toBe(
                false,
            );
            expect(SettingsStore.disabledMessage("feature_element_call_document_pip")).toBe(
                "Not available in BrandedClient Desktop yet.",
            );
        });

        it("leaves the flag alone in Element Web", async () => {
            await SettingsStore.setValue("feature_element_call_react", null, SettingLevel.DEVICE, true);
            await SettingsStore.setValue("feature_element_call_document_pip", null, SettingLevel.DEVICE, true);

            expect(SettingsStore.getValue("feature_element_call_document_pip")).toBe(true);
            expect(SettingsStore.disabledMessage("feature_element_call_document_pip")).toBeUndefined();
        });
    });
});
