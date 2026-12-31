/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import SettingController from "./SettingController";
import { type SettingLevel } from "../SettingLevel";
import { _t } from "../../languageHandler";
import PlatformPeg from "../../PlatformPeg";

/**
 * Keeps a setting off where the platform cannot open a Picture-in-Picture window (see
 * `BasePlatform.supportsPipWindow`): in a browser without the Document Picture-in-Picture API. The setting
 * is still listed there, greyed out with the reason.
 */
export default class PipWindowUnsupportedController extends SettingController {
    private get supported(): boolean {
        return PlatformPeg.get()?.supportsPipWindow() ?? false;
    }

    public getValueOverride(
        level: SettingLevel,
        roomId: string | null,
        calculatedValue: any,
        calculatedAtLevel: SettingLevel | null,
    ): any {
        return this.supported ? null : false;
    }

    public get settingDisabled(): boolean | string {
        return this.supported ? false : _t("labs|feature_element_call_document_pip_unsupported");
    }
}
