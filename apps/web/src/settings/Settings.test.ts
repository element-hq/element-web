/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, afterEach, beforeEach } from "vitest";

import { SettingLevel } from "./SettingLevel";
import SettingsStore from "./SettingsStore";
import SdkConfig from "../SdkConfig";

describe("Settings", () => {
    describe("feature_element_call_document_pip", () => {
        beforeEach(async () => {
            SdkConfig.add({ brand: "BrandedClient" });
            await SettingsStore.setValue("feature_element_call_react", null, SettingLevel.DEVICE, true);
            await SettingsStore.setValue("feature_element_call_document_pip", null, SettingLevel.DEVICE, true);
        });

        afterEach(async () => {
            window.electron = undefined;
            await SettingsStore.setValue("feature_element_call_document_pip", null, SettingLevel.DEVICE, null);
            await SettingsStore.setValue("feature_element_call_react", null, SettingLevel.DEVICE, null);
            SdkConfig.reset();
        });

        it("keeps the flag off and explains why in Element Desktop", () => {
            window.electron = {} as Electron;

            expect(SettingsStore.getValue("feature_element_call_document_pip")).toBe(false);
            expect(SettingsStore.canSetValue("feature_element_call_document_pip", null, SettingLevel.DEVICE)).toBe(
                false,
            );
            expect(SettingsStore.disabledMessage("feature_element_call_document_pip")).toBe(
                "Not available in BrandedClient Desktop yet.",
            );
        });

        it("leaves the flag alone in Element Web", () => {
            expect(SettingsStore.getValue("feature_element_call_document_pip")).toBe(true);
            expect(SettingsStore.disabledMessage("feature_element_call_document_pip")).toBeUndefined();
        });

        it("keeps the flag off and explains why without the React component", async () => {
            await SettingsStore.setValue("feature_element_call_react", null, SettingLevel.DEVICE, false);

            expect(SettingsStore.getValue("feature_element_call_document_pip")).toBe(false);
            expect(SettingsStore.canSetValue("feature_element_call_document_pip", null, SettingLevel.DEVICE)).toBe(
                false,
            );
            expect(SettingsStore.disabledMessage("feature_element_call_document_pip")).toBe(
                "Requires rendering Element Call as a React component.",
            );
        });

        it("shows the Element Desktop reason when the React component is also off", async () => {
            await SettingsStore.setValue("feature_element_call_react", null, SettingLevel.DEVICE, false);
            window.electron = {} as Electron;

            expect(SettingsStore.disabledMessage("feature_element_call_document_pip")).toBe(
                "Not available in BrandedClient Desktop yet.",
            );
        });
    });

    describe("feature_retention", () => {
        afterEach(async () => {
            await SettingsStore.setValue("feature_simplified_sliding_sync", null, SettingLevel.DEVICE, null);
        });

        it("explains why it is off while Sliding Sync is enabled", async () => {
            await SettingsStore.setValue("feature_simplified_sliding_sync", null, SettingLevel.DEVICE, true);

            expect(SettingsStore.getValue("feature_retention")).toBe(false);
            expect(SettingsStore.disabledMessage("feature_retention")).toBe(
                "Retention policy cannot be enabled while Sliding Sync is enabled.",
            );
        });
    });
});
