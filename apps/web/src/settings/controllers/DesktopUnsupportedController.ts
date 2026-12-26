/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import SettingController from "./SettingController";
import { type SettingLevel } from "../SettingLevel";
import { _t } from "../../languageHandler";
import SdkConfig from "../../SdkConfig";

/**
 * Keeps a setting at a fixed value in Element Desktop, for features that only work in the browser so far.
 * The setting is still listed there, greyed out with a note that it is not available in the desktop app.
 */
export default class DesktopUnsupportedController extends SettingController {
    /**
     * @param forcedValue The value the setting has in Element Desktop.
     */
    public constructor(private readonly forcedValue: boolean = false) {
        super();
    }

    public getValueOverride(
        level: SettingLevel,
        roomId: string | null,
        calculatedValue: any,
        calculatedAtLevel: SettingLevel | null,
    ): any {
        return window.electron ? this.forcedValue : null;
    }

    public get settingDisabled(): boolean | string {
        if (!window.electron) return false;
        return _t("labs|not_available_on_desktop", { brand: SdkConfig.get().brand });
    }
}
