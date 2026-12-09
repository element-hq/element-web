/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { type I18nApi } from "@element-hq/element-web-module-api";

import { _t as _tFromModule } from "../i18n/i18n";

const MINUTE_MS = 60000;
const HOUR_MS = MINUTE_MS * 60;
const DAY_MS = HOUR_MS * 24;

/**
 * Formats a number of seconds into a human-readable string.
 * @param inSeconds
 */
export function formatSeconds(
    inSeconds: number,
    opts?: { hoursMinLength?: number; minutesMinLength?: number },
): string {
    const isNegative = inSeconds < 0;
    inSeconds = Math.abs(inSeconds);

    const hoursMinLength = opts?.hoursMinLength ?? 2;
    const hours = Math.floor(inSeconds / (60 * 60));
    const hoursText = hours.toFixed(0).padStart(hoursMinLength, "0");

    const minutesMinLength = hours > 0 ? 2 : (opts?.minutesMinLength ?? 2);
    const minutes = Math.floor((inSeconds % (60 * 60)) / 60);
    const minutesText = minutes.toFixed(0).padStart(minutesMinLength, "0");

    const seconds = Math.round((inSeconds % (60 * 60)) % 60);
    const secondsText = seconds.toFixed(0).padStart(2, "0");

    let output = "";
    if (hours > 0) output += `${hoursText}:`;
    output += `${minutesText}:${secondsText}`;

    if (isNegative) {
        output = "-" + output;
    }

    return output;
}

/**
 * Formats dates to be compatible with attributes of a `<input type="date">`. Dates
 * should be formatted like "2020-06-23" (formatted according to ISO8601).
 *
 * @param date The date to format.
 * @returns The date string in ISO8601 format ready to be used with an `<input>`
 */
export function formatDateForInput(date: Date): string {
    const year = `${date.getFullYear()}`.padStart(4, "0");
    const month = `${date.getMonth() + 1}`.padStart(2, "0");
    const day = `${date.getDate()}`.padStart(2, "0");
    return `${year}-${month}-${day}`;
}

/**
 * Formats a duration in milliseconds as a short, translated string in the largest whole unit
 * (days, hours, minutes or seconds), rounding to the nearest value of that unit.
 * For example, 23:13:57 formats to "23h", 24:13:57 to "1d" and 44:56:56 to "2d".
 *
 * @param durationMs The duration in milliseconds.
 * @param i18nApi Optional i18n API to translate with. Defaults to the module translations.
 * @returns The formatted duration.
 */
export function formatDuration(durationMs: number, i18nApi?: I18nApi): string {
    const _t = i18nApi?.translate ?? _tFromModule;

    if (durationMs >= DAY_MS) {
        return _t("time|short_days", { value: Math.round(durationMs / DAY_MS) });
    }
    if (durationMs >= HOUR_MS) {
        return _t("time|short_hours", { value: Math.round(durationMs / HOUR_MS) });
    }
    if (durationMs >= MINUTE_MS) {
        return _t("time|short_minutes", { value: Math.round(durationMs / MINUTE_MS) });
    }
    return _t("time|short_seconds", { value: Math.round(durationMs / 1000) });
}
