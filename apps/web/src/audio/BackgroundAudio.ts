/*
Copyright 2024 New Vector Ltd.
Copyright 2024 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/src/logger";

import { createAudioContext } from "./compat";

const formatMap = {
    mp3: "audio/mpeg",
    ogg: "audio/ogg",
};

export class BackgroundAudio {
    private audioContext = createAudioContext();
    private sounds: Record<string, AudioBuffer> = {};
    /** How many sounds started here are still going. */
    private playing = 0;
    private resuming = 0;

    public async pickFormatAndPlay<F extends Array<keyof typeof formatMap>>(
        urlPrefix: string,
        formats: F,
        loop = false,
        signal?: AbortSignal,
    ): Promise<AudioBufferSourceNode | undefined> {
        const format = this.pickFormat(...formats);
        if (!format) {
            console.log("Browser doesn't support any of the formats", formats);
            // Will probably never happen. If happened, format="" and will fail to load audio. Who cares...
        }

        return this.play(`${urlPrefix}.${format}`, loop, signal);
    }

    public async play(url: string, loop = false, signal?: AbortSignal): Promise<AudioBufferSourceNode | undefined> {
        if (!this.sounds.hasOwnProperty(url)) {
            // No cache, fetch it
            const response = await fetch(url);
            if (response.status != 200) {
                logger.warn("Failed to fetch error audio");
            }
            const buffer = await response.arrayBuffer();
            const sound = await this.audioContext.decodeAudioData(buffer);
            this.sounds[url] = sound;
        }
        if (signal?.aborted) return;

        this.resuming++;
        try {
            await this.audioContext.resume();
        } finally {
            this.resuming--;
        }

        if (signal?.aborted) {
            if (this.playing === 0 && this.resuming === 0) {
                void this.audioContext.suspend();
            }
            return;
        }

        const source = this.audioContext.createBufferSource();
        source.buffer = this.sounds[url];
        source.loop = loop;
        source.connect(this.audioContext.destination);

        this.playing++;
        source.onended = () => {
            source.disconnect();
            this.playing--;
            // Every sound played here shares the one context, which is suspended rather than closed so
            // that it can be reused. Suspending it while another sound is still going would cut that
            // one off mid-way and leave it to pick up again the next time anything is played.
            if (this.playing === 0 && this.resuming === 0) {
                void this.audioContext.suspend();
            }
        };

        source.start();
        return source;
    }

    private pickFormat<F extends Array<keyof typeof formatMap>>(...formats: F): F[number] | null {
        // Detect supported formats
        const audioElement = document.createElement("audio");

        for (const format of formats) {
            if (audioElement.canPlayType(formatMap[format])) {
                return format;
            }
        }
        return null;
    }
}
