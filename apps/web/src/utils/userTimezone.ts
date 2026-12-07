/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import {
    type MatrixClient,
    MatrixError,
    ProfileKeyMSC4175Timezone,
    ProfileKeyTimezone,
} from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import { getTwelveHourOptions } from "../DateUtils";

/**
 * Fetches the timezone a user has declared in their extended profile.
 *
 * @param client The Matrix client to fetch the profile with.
 * @param userId The ID of the user whose timezone is being fetched.
 * @returns The IANA timezone name, or undefined if the server does not support extended profiles,
 *          the user has not set a timezone, or the browser does not recognise it.
 */
export async function fetchUserTimezone(client: MatrixClient, userId: string): Promise<string | undefined> {
    try {
        if (!(await client.doesServerSupportExtendedProfiles())) {
            return undefined;
        }

        const userProfile = await client.getExtendedProfile(userId);
        // In a future spec release, remove support for legacy key.
        const timezone = userProfile[ProfileKeyTimezone] ?? userProfile[ProfileKeyMSC4175Timezone];
        if (timezone === undefined) {
            return undefined;
        }
        if (typeof timezone !== "string") {
            throw new Error("Timezone value was not a string");
        }
        // Throws if the browser does not recognise the timezone.
        formatTimeInTimezone(timezone, false);
        return timezone;
    } catch (ex) {
        // M_NOT_FOUND just means the user has no extended profile.
        if (!(ex instanceof MatrixError && ex.errcode === "M_NOT_FOUND")) {
            logger.warn(`Could not get timezone for ${userId}`, ex);
        }
        return undefined;
    }
}

/**
 * Formats the time in the given timezone as hours, minutes and UTC offset, e.g. "09:41 GMT+1".
 *
 * @param timezone The IANA timezone name.
 * @param showTwelveHour Whether to use a 12-hour clock.
 * @param date The time to format. Defaults to now.
 */
export function formatTimeInTimezone(timezone: string, showTwelveHour: boolean, date = new Date()): string {
    return date.toLocaleString(undefined, {
        ...getTwelveHourOptions(showTwelveHour),
        timeZone: timezone,
        hour: "2-digit",
        minute: "2-digit",
        timeZoneName: "shortOffset",
    });
}
