/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import EventEmitter from "node:events";
import { vi } from "vitest";
import { SimpleObservable } from "matrix-widget-api";

import { type Playback, PlaybackState } from "../../audio/Playback";
import { type PlaybackClock } from "../../audio/PlaybackClock";
import { UPDATE_EVENT } from "../../stores/AsyncStore";
import { type PublicInterface } from "./@types/common";

/**
 * Builds a small file that reads as Ogg Opus: the two header pages, then pages of audio packets.
 * It cannot be decoded, tests using it mock the decoding.
 * @param durationSeconds The duration of the audio packets of the file
 * @param declaredSeconds The duration the file declares, the same unless given
 * @param channelCount The number of channels the file declares
 */
export const createOggOpusBuffer = (
    durationSeconds = 10,
    declaredSeconds = durationSeconds,
    channelCount = 1,
): ArrayBuffer => {
    const text = (value: string): number[] => [...value].map((c) => c.charCodeAt(0));
    const page = (packets: number[][]): number[] => {
        const header = new DataView(new ArrayBuffer(27));
        text("OggS").forEach((c, i) => header.setUint8(i, c));
        header.setBigUint64(6, BigInt(declaredSeconds * 48000), true);
        header.setUint8(26, packets.length); // one segment per packet
        return [...new Uint8Array(header.buffer), ...packets.map((packet) => packet.length), ...packets.flat()];
    };

    // The header is its name, a version, the channel count, then fields which are not read
    const opusHead = [...text("OpusHead"), 1, channelCount, ...new Array<number>(9).fill(0)];
    const bytes = [...page([opusHead]), ...page([text("OpusTags")])];
    // Each audio packet is a single byte which says that it holds one frame of 20ms
    for (let packetCount = durationSeconds * 50; packetCount > 0; packetCount -= 255) {
        bytes.push(...page(Array.from({ length: Math.min(packetCount, 255) }, () => [0x08])));
    }
    return new Uint8Array(bytes).buffer;
};

export const createTestPlayback = (overrides: Partial<Playback> = {}): Playback => {
    const eventEmitter = new EventEmitter();

    return {
        thumbnailWaveform: [1, 2, 3],
        sizeBytes: 23,
        waveform: [4, 5, 6],
        waveformData: new SimpleObservable<number[]>(),
        destroy: vi.fn(),
        play: vi.fn(),
        prepare: vi.fn(),
        pause: vi.fn(),
        stop: vi.fn(),
        toggle: vi.fn(),
        skipTo: vi.fn(),
        isPlaying: false,
        isStarting: false,
        clockInfo: createTestPlaybackClock(),
        currentState: PlaybackState.Stopped,
        emit: (event: PlaybackState, ...args: any[]): boolean => {
            eventEmitter.emit(event, ...args);
            eventEmitter.emit(UPDATE_EVENT, event, ...args);
            return true;
        },
        // EventEmitter
        on: eventEmitter.on.bind(eventEmitter) as Playback["on"],
        once: eventEmitter.once.bind(eventEmitter) as Playback["once"],
        off: eventEmitter.off.bind(eventEmitter) as Playback["off"],
        addListener: eventEmitter.addListener.bind(eventEmitter) as Playback["addListener"],
        removeListener: eventEmitter.removeListener.bind(eventEmitter) as Playback["removeListener"],
        removeAllListeners: eventEmitter.removeAllListeners.bind(eventEmitter) as Playback["removeAllListeners"],
        getMaxListeners: eventEmitter.getMaxListeners.bind(eventEmitter) as Playback["getMaxListeners"],
        setMaxListeners: eventEmitter.setMaxListeners.bind(eventEmitter) as Playback["setMaxListeners"],
        listeners: eventEmitter.listeners.bind(eventEmitter) as Playback["listeners"],
        rawListeners: eventEmitter.rawListeners.bind(eventEmitter) as Playback["rawListeners"],
        listenerCount: eventEmitter.listenerCount.bind(eventEmitter) as Playback["listenerCount"],
        eventNames: eventEmitter.eventNames.bind(eventEmitter) as Playback["eventNames"],
        prependListener: eventEmitter.prependListener.bind(eventEmitter) as Playback["prependListener"],
        prependOnceListener: eventEmitter.prependOnceListener.bind(eventEmitter) as Playback["prependOnceListener"],
        liveData: new SimpleObservable<number[]>(),
        durationSeconds: 31415,
        timeSeconds: 3141,
        ...overrides,
    } as PublicInterface<Playback> as Playback;
};

export const createTestPlaybackClock = (): PlaybackClock => {
    return {
        durationSeconds: 31,
        timeSeconds: 41,
        liveData: new SimpleObservable<number[]>(),
        populatePlaceholdersFrom: vi.fn(),
        flagLoadTime: vi.fn(),
        flagStart: vi.fn(),
        flagStop: vi.fn(),
        syncTo: vi.fn(),
        destroy: vi.fn(),
    } as PublicInterface<PlaybackClock> as PlaybackClock;
};
