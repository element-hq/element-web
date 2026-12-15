/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { type Addon, types, useGlobals } from "storybook/manager-api";
import { Select } from "storybook/internal/components";
import React from "react";
import { GlobeIcon } from "@storybook/icons";

const languages: string[] = JSON.parse(process.env.STORYBOOK_LANGUAGES!);

/**
 * Returns the title of a language in the user's locale.
 */
function languageTitle(language: string): string {
    const normalisedLang = language.toLowerCase().replace("_", "-");
    return new Intl.DisplayNames([normalisedLang], { type: "language", style: "short" }).of(normalisedLang) || language;
}

export const languageAddon: Addon = {
    title: "Language Selector",
    type: types.TOOL,
    render: () => {
        // oxlint-disable-next-line react-hooks/rules-of-hooks
        const [globals, updateGlobals] = useGlobals();
        const selectedLanguage = globals.language || "en";

        return (
            <Select
                // Select only reads the selected option on mount, so remount it when the global changes elsewhere
                key={selectedLanguage}
                ariaLabel="Language"
                icon={<GlobeIcon />}
                defaultOptions={selectedLanguage}
                options={languages.map((language) => ({ title: languageTitle(language), value: language }))}
                onSelect={(language) => updateGlobals({ language })}
            />
        );
    },
};
