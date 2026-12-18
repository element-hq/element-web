/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import preview from "../../../../.storybook/preview";
import React from "react";
import TimelineSeparator from "./TimelineSeparator";
import styles from "./TimelineSeparator.module.css";

const meta = preview.meta({
    title: "Timeline/Timeline Meta/TimelineSeparator",
    component: TimelineSeparator,
    tags: ["autodocs"],
    args: {
        label: "Label Separator",
        children: "Timeline Separator",
    },
});

export const Default = meta.story();

export const WithHtmlChild = meta.story({
    args: {
        label: "Custom Label",
        children: (
            <h2 className={styles.timelineSeparator} aria-hidden="true">
                Thursday
            </h2>
        ),
    },
});

export const WithDateEvent = meta.story({
    args: {
        label: "Date Event Separator",
        children: "Wednesday",
    },
});

export const WithLateEvent = meta.story({
    args: {
        label: "Late Event Separator",
        children: "Fri, Jan 9, 2026",
    },
});

export const WithoutChildren = meta.story({
    args: {
        children: undefined,
        label: "Separator without children",
    },
});
