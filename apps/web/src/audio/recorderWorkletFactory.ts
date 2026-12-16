/*
Copyright 2024 New Vector Ltd.
Copyright 2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

export default function recorderWorkletFactory(context: AudioContext): Promise<void> {
    return context.audioWorklet.addModule(
        /* webpackChunkName: "recorder.worklet" */ new URL("./RecorderWorklet.ts", import.meta.url),
    );
}
