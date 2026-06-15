/*
 * Copyright 2026 Element Creations Ltd.
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

export { ModuleLoader, ModuleIncompatibleError } from "./loader";
export type { Api, Module, ModuleFactory } from "./api";
export type { Config, ConfigApi } from "./api/config";
export type {
    I18nApi,
    Variables,
    StringVariables,
    RichVariables,
    Translations,
    LanguageTranslations,
    SubstitutionValue,
    Tags,
} from "./api/i18n";
export type * from "./models/event";
export type * from "./models/Room";
export type * from "./models/RoomStateEvent";
export type * from "./api/composer";
export type * from "./api/custom-components";
export type * from "./api/extras";
export type * from "./api/auth";
export type * from "./api/dialog";
export type * from "./api/x509";
export type * from "./api/profile";
export type * from "./api/navigation";
export type * from "./api/builtins";
export type * from "./api/stores";
export { SettingsLevel } from "./api/stores";
export type * from "./api/client";
export type * from "./api/widget-lifecycle";
export type * from "./api/widget";
export type * from "./api/customisations";
export { UIComponent } from "./api/customisations";
export type * from "./api/storage-helper";
export * from "./api/settings";
export * from "./api/watchable";
export type * from "./utils";
export type * from "./api/urlpreview";
export type * from "./api/document-preview";
