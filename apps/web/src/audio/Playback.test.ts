/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { logger } from "matrix-js-sdk/src/logger";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";

import { createAudioContext, decodeOgg } from "./compat";
import { Playback, PlaybackState } from "./Playback";
import { PlaybackManager } from "./PlaybackManager";
import { createOggOpusBuffer } from "test-utils/audio";

vi.mock("../WorkerManager", () => ({
    WorkerManager: vi.fn(function () {
        return {
            call: vi.fn().mockResolvedValue({ waveform: [0, 0, 1, 1] }),
        };
    }),
}));

vi.mock("./compat", () => ({
    createAudioContext: vi.fn(),
    decodeOgg: vi.fn(),
}));

describe("Playback", () => {
    const mockAudioBufferSourceNode = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
    };
    const mockMediaElementSourceNode = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        connect: vi.fn(),
        disconnect: vi.fn(),
    };
    const mockAudioContext = {
        decodeAudioData: vi.fn(),
        suspend: vi.fn(),
        resume: vi.fn(),
        close: vi.fn().mockResolvedValue(undefined),
        createBufferSource: vi.fn().mockReturnValue(mockAudioBufferSourceNode),
        createMediaElementSource: vi.fn().mockReturnValue(mockMediaElementSourceNode),
        currentTime: 1337,
    };

    const mockAudioBuffer = {
        duration: 99,
        getChannelData: vi.fn(),
    };

    const mockChannelData = new Float32Array();

    beforeEach(() => {
        vi.spyOn(logger, "error").mockRestore();
        mockAudioBufferSourceNode.addEventListener.mockClear();
        mockAudioBuffer.getChannelData.mockClear().mockReturnValue(mockChannelData);
        mockAudioContext.decodeAudioData.mockReset().mockResolvedValue(mockAudioBuffer);
        mockAudioContext.resume.mockClear().mockResolvedValue(undefined);
        mockAudioContext.suspend.mockClear().mockResolvedValue(undefined);
        vi.mocked(decodeOgg).mockClear().mockResolvedValue(new ArrayBuffer(1));
        vi.mocked(createAudioContext).mockReturnValue(mockAudioContext as unknown as AudioContext);
    });

    it("initialises correctly", () => {
        const buffer = new ArrayBuffer(8);

        const playback = new Playback(buffer);
        playback.clockInfo.durationSeconds = mockAudioBuffer.duration;

        expect(playback.sizeBytes).toEqual(8);
        expect(playback.clockInfo).toBeTruthy();
        expect(playback.liveData).toBe(playback.clockInfo.liveData);
        expect(playback.timeSeconds).toBe(1337 % 99);
        expect(playback.currentState).toEqual(PlaybackState.Decoding);
    });

    it("toggles playback on from stopped state", async () => {
        const playback = new Playback(createOggOpusBuffer());
        await playback.prepare();
        // state is Stopped
        await playback.toggle();

        expect(mockAudioBufferSourceNode.start).toHaveBeenCalled();
        expect(mockAudioContext.resume).toHaveBeenCalled();
        expect(playback.currentState).toEqual(PlaybackState.Playing);
    });

    it("toggles playback to paused from playing state", async () => {
        const playback = new Playback(createOggOpusBuffer());
        await playback.prepare();
        await playback.toggle();
        expect(playback.currentState).toEqual(PlaybackState.Playing);

        await playback.toggle();

        expect(mockAudioContext.suspend).toHaveBeenCalled();
        expect(playback.currentState).toEqual(PlaybackState.Paused);
    });

    it("stop playbacks", async () => {
        const playback = new Playback(createOggOpusBuffer());
        await playback.prepare();
        await playback.toggle();
        expect(playback.currentState).toEqual(PlaybackState.Playing);

        await playback.stop();

        expect(mockAudioContext.suspend).toHaveBeenCalled();
        expect(playback.currentState).toEqual(PlaybackState.Stopped);
    });

    it("stop when audio source ended", async () => {
        const playback = new Playback(createOggOpusBuffer());
        await playback.prepare();
        await playback.play();

        // Simulate the audio source ending by calling the 'ended' event listener
        const endedListener = mockAudioBufferSourceNode.addEventListener.mock.calls.find(
            (call) => call[0] === "ended",
        )![1];
        await endedListener();

        // AudioContext should be suspended
        expect(mockAudioContext.suspend).toHaveBeenCalled();
        // Playback state should be Stopped
        expect(playback.currentState).toEqual(PlaybackState.Stopped);
        // Clock should be reset to 0
        expect(playback.timeSeconds).toEqual(0);
    });

    it("only keeps the decoded audio while playing or paused", async () => {
        const playback = new Playback(createOggOpusBuffer());
        await playback.prepare();

        // Decoded once, for the waveform and the duration only
        expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(1);
        expect(playback).toMatchObject({ audioBuf: undefined });

        await playback.play();
        expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(2);
        expect(playback).toMatchObject({ audioBuf: mockAudioBuffer });

        await playback.pause();
        expect(playback).toMatchObject({ audioBuf: mockAudioBuffer });

        await playback.stop();
        expect(playback).toMatchObject({ audioBuf: undefined, source: undefined });

        // A seek does not decode it: the position is kept for the next play
        mockAudioBufferSourceNode.start.mockClear();
        await playback.skipTo(30);
        expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(2);
        expect(playback).toMatchObject({ audioBuf: undefined });
        expect(playback.currentState).toEqual(PlaybackState.Paused);
        expect(playback.timeSeconds).toEqual(30);

        await playback.play();
        expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(3);
        expect(mockAudioBufferSourceNode.start.mock.calls).toEqual([[mockAudioContext.currentTime, 30]]);
        expect(playback.currentState).toEqual(PlaybackState.Playing);

        // Once stopped, it plays from the beginning again
        await playback.stop();
        mockAudioBufferSourceNode.start.mockClear();
        await playback.play();
        expect(mockAudioBufferSourceNode.start.mock.calls).toEqual([[]]);
    });

    it("stays stopped when the audio cannot be decoded again", async () => {
        vi.spyOn(logger, "error").mockReturnValue(undefined);
        vi.spyOn(logger, "warn").mockReturnValue(undefined);
        const playback = new Playback(createOggOpusBuffer());
        await playback.prepare();
        mockAudioContext.decodeAudioData.mockRejectedValue(new Error("test"));
        vi.mocked(decodeOgg).mockRejectedValue(new Error("test"));

        await expect(playback.play()).resolves.toBeUndefined();

        expect(playback.currentState).toEqual(PlaybackState.Stopped);
        expect(mockAudioContext.resume).not.toHaveBeenCalled();
    });

    it("does not pause nor stop before it is prepared", async () => {
        const playback = new Playback(createOggOpusBuffer());

        await playback.pause();
        await playback.stop();
        expect(playback.currentState).toEqual(PlaybackState.Decoding);

        // It can still be prepared
        await playback.prepare();
        expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(1);
        expect(playback.currentState).toEqual(PlaybackState.Stopped);
    });

    it("does not fail when destroyed with calls waiting", async () => {
        const playback = new Playback(createOggOpusBuffer());
        await playback.prepare();
        const decoding = Promise.withResolvers<typeof mockAudioBuffer>();
        mockAudioContext.decodeAudioData.mockReturnValueOnce(decoding.promise);
        const played = playback.play();
        await vi.waitFor(() => expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(2));
        const calls = Promise.all([played, playback.skipTo(3), playback.pause(), playback.stop()]);

        playback.destroy();
        // The closed context refuses the calls
        mockAudioContext.suspend.mockRejectedValue(new Error("closed"));
        mockAudioContext.resume.mockRejectedValue(new Error("closed"));
        decoding.reject(new Error("closed"));

        await expect(calls).resolves.toBeDefined();
        expect(mockAudioContext.resume).not.toHaveBeenCalled();
    });

    it("pauses a playback which is starting when another one is played", async () => {
        const manager = new PlaybackManager();
        const first = manager.createPlaybackInstance(createOggOpusBuffer());
        const second = manager.createPlaybackInstance(createOggOpusBuffer());
        await Promise.all([first.prepare(), second.prepare()]);
        const decoding = Promise.withResolvers<typeof mockAudioBuffer>();
        mockAudioContext.decodeAudioData.mockReturnValueOnce(decoding.promise);

        const firstPlayed = first.play();
        await vi.waitFor(() => expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(3));
        const secondPlayed = second.play();
        decoding.resolve(mockAudioBuffer);
        await Promise.all([firstPlayed, secondPlayed]);

        expect(second.currentState).toEqual(PlaybackState.Playing);
        // The first one never played
        expect(first.currentState).toEqual(PlaybackState.Stopped);
        expect(first.isStarting).toBe(false);
    });

    describe("calls made while the audio is decoded again", () => {
        let playback: Playback;
        let decoding: PromiseWithResolvers<typeof mockAudioBuffer>;

        /** Waits for the decoding which the last call started */
        const decodingStarted = (): Promise<void> =>
            vi.waitFor(() => expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(2));

        beforeEach(async () => {
            playback = new Playback(createOggOpusBuffer());
            await playback.prepare();
            mockAudioBufferSourceNode.start.mockClear();
            decoding = Promise.withResolvers();
            mockAudioContext.decodeAudioData.mockReturnValueOnce(decoding.promise);
        });

        it("starts once when played twice", async () => {
            const played = Promise.all([playback.play(), playback.play()]);
            expect(playback.isStarting).toBe(true);
            decoding.resolve(mockAudioBuffer);
            await played;

            expect(mockAudioBufferSourceNode.start).toHaveBeenCalledTimes(1);
            expect(playback.currentState).toEqual(PlaybackState.Playing);
            expect(playback.isStarting).toBe(false);
        });

        it.each([
            ["paused", (): Promise<void> => playback.pause()],
            ["stopped", (): Promise<void> => playback.stop()],
            // The button toggles it off again
            ["toggled", (): Promise<void> => playback.toggle()],
        ])("does not play when %s before the decoding", async (_name, halt) => {
            await Promise.all([playback.play(), halt()]);

            expect(mockAudioBufferSourceNode.start).not.toHaveBeenCalled();
            // It never played: it is not shown as paused
            expect(playback.currentState).toEqual(PlaybackState.Stopped);

            // It can still be played after that
            decoding.resolve(mockAudioBuffer);
            await playback.play();
            expect(mockAudioBufferSourceNode.start).toHaveBeenCalledTimes(1);
            expect(playback.currentState).toEqual(PlaybackState.Playing);
        });

        it("does not play when paused during the decoding", async () => {
            const played = playback.play();
            await decodingStarted();
            const paused = playback.pause();
            decoding.resolve(mockAudioBuffer);
            await Promise.all([played, paused]);

            expect(playback.currentState).toEqual(PlaybackState.Stopped);
            expect(playback).toMatchObject({ audioBuf: undefined });
            expect(mockAudioBufferSourceNode.start).not.toHaveBeenCalled();
            expect(mockAudioContext.resume).not.toHaveBeenCalled();
        });

        it("plays from the position of a seek made before", async () => {
            decoding.resolve(mockAudioBuffer);
            await Promise.all([playback.skipTo(30), playback.play()]);

            // Started once, from the position of the seek
            expect(mockAudioBufferSourceNode.start.mock.calls).toEqual([[mockAudioContext.currentTime, 30]]);
            expect(playback.currentState).toEqual(PlaybackState.Playing);
            expect(playback.timeSeconds).toEqual(30);
        });

        it("keeps playing after a seek made during the start", async () => {
            const played = playback.play();
            await decodingStarted();
            const seeked = playback.skipTo(30);
            decoding.resolve(mockAudioBuffer);
            await Promise.all([played, seeked]);

            expect(mockAudioBufferSourceNode.start.mock.calls).toEqual([[], [mockAudioContext.currentTime, 30]]);
            expect(playback.currentState).toEqual(PlaybackState.Playing);
            expect(mockAudioContext.resume.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
                mockAudioContext.suspend.mock.invocationCallOrder.at(-1)!,
            );
        });
    });

    it("waits for prepare() when played before it has ended", async () => {
        const decoding = Promise.withResolvers<typeof mockAudioBuffer>();
        mockAudioContext.decodeAudioData.mockReturnValueOnce(decoding.promise);
        const playback = new Playback(createOggOpusBuffer());
        const prepared = playback.prepare();
        const played = playback.play();
        await vi.waitFor(() => expect(mockAudioContext.decodeAudioData).toHaveBeenCalled());
        expect(mockAudioContext.resume).not.toHaveBeenCalled();

        decoding.resolve(mockAudioBuffer);
        await Promise.all([prepared, played]);

        // The end of prepare() did not stop it
        expect(playback.currentState).toEqual(PlaybackState.Playing);
    });

    it("does not make the next playback wait when destroyed while decoding", async () => {
        // A decoding which never ends
        mockAudioContext.decodeAudioData.mockReturnValueOnce(new Promise(() => {}));
        const first = new Playback(createOggOpusBuffer());
        void first.prepare();
        await vi.waitFor(() => expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(1));
        const second = new Playback(createOggOpusBuffer());
        const prepared = second.prepare();

        first.destroy();
        await prepared;

        expect(second.currentState).toEqual(PlaybackState.Stopped);
    });

    it("decodes one playback at a time when preparing", async () => {
        const decoding = Promise.withResolvers<typeof mockAudioBuffer>();
        mockAudioContext.decodeAudioData.mockReturnValueOnce(decoding.promise);
        const first = new Playback(createOggOpusBuffer()).prepare();
        const second = new Playback(createOggOpusBuffer()).prepare();

        await vi.waitFor(() => expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(1));
        await Promise.resolve();
        expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(1);

        decoding.resolve(mockAudioBuffer);
        await Promise.all([first, second]);
        expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(2);
    });

    it("releases the audio when destroyed", async () => {
        const playback = new Playback(createOggOpusBuffer());
        await playback.prepare();
        await playback.play();

        playback.destroy();

        expect(mockAudioBufferSourceNode.disconnect).toHaveBeenCalled();
        expect(playback).toMatchObject({ source: undefined, audioBuf: undefined, buf: undefined });
        await vi.waitFor(() => expect(mockAudioContext.close).toHaveBeenCalled());

        // Playing it again does nothing
        mockAudioContext.resume.mockClear();
        await playback.play();
        expect(mockAudioContext.resume).not.toHaveBeenCalled();
    });

    it("does not keep the decoded audio when destroyed while preparing", async () => {
        const decoding = Promise.withResolvers<typeof mockAudioBuffer>();
        mockAudioContext.decodeAudioData.mockReturnValue(decoding.promise);
        const playback = new Playback(createOggOpusBuffer());
        const prepared = playback.prepare();
        // The decoding starts once the one of the previous playback has ended
        await vi.waitFor(() => expect(mockAudioContext.decodeAudioData).toHaveBeenCalled());

        playback.destroy();
        decoding.resolve(mockAudioBuffer);
        await prepared;

        expect(playback).toMatchObject({ audioBuf: undefined });
        // The waveform is not computed for nobody
        expect(mockAudioBuffer.getChannelData).not.toHaveBeenCalled();
    });

    it("does not try the ogg fallback when destroyed while decoding", async () => {
        const decoding = Promise.withResolvers<typeof mockAudioBuffer>();
        mockAudioContext.decodeAudioData.mockReturnValue(decoding.promise);
        const playback = new Playback(createOggOpusBuffer());
        const prepared = playback.prepare();
        // The decoding starts once the one of the previous playback has ended
        await vi.waitFor(() => expect(mockAudioContext.decodeAudioData).toHaveBeenCalled());

        playback.destroy();
        decoding.reject(new Error("context closed"));
        await prepared;

        expect(decodeOgg).not.toHaveBeenCalled();
    });

    it("does not fail when the ogg fallback fails after being destroyed", async () => {
        vi.spyOn(logger, "error").mockReturnValue(undefined);
        vi.spyOn(logger, "warn").mockReturnValue(undefined);
        const fallback = Promise.withResolvers<ArrayBuffer>();
        mockAudioContext.decodeAudioData.mockRejectedValue(new Error("test"));
        vi.mocked(decodeOgg).mockReturnValue(fallback.promise);
        const playback = new Playback(createOggOpusBuffer());
        const prepared = playback.prepare();
        await vi.waitFor(() => expect(decodeOgg).toHaveBeenCalled());

        playback.destroy();
        fallback.reject(new Error("test"));

        await expect(prepared).resolves.toBeUndefined();
    });

    describe("prepare()", () => {
        it("decodes audio data when not greater than 5mb", async () => {
            const playback = new Playback(createOggOpusBuffer());

            await playback.prepare();

            expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(1);
            expect(mockAudioBuffer.getChannelData).toHaveBeenCalledWith(0);

            // clock was updated
            expect(playback.clockInfo.durationSeconds).toEqual(mockAudioBuffer.duration);
            expect(playback.durationSeconds).toEqual(mockAudioBuffer.duration);

            expect(playback.currentState).toEqual(PlaybackState.Stopped);
        });

        it("tries to decode ogg when decodeAudioData fails", async () => {
            // stub logger to keep console clean from expected error
            vi.spyOn(logger, "error").mockReturnValue(undefined);
            vi.spyOn(logger, "warn").mockReturnValue(undefined);

            const decodingError = new Error("test");
            mockAudioContext.decodeAudioData
                .mockRejectedValueOnce(decodingError)
                .mockResolvedValueOnce(mockAudioBuffer);

            const playback = new Playback(createOggOpusBuffer());

            await playback.prepare();

            expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(2);
            expect(decodeOgg).toHaveBeenCalled();

            // clock was updated
            expect(playback.clockInfo.durationSeconds).toEqual(mockAudioBuffer.duration);
            expect(playback.durationSeconds).toEqual(mockAudioBuffer.duration);

            expect(playback.currentState).toEqual(PlaybackState.Stopped);
        });

        it("hands the ogg fallback a buffer which decodeAudioData has not detached", async () => {
            // stub logger to keep console clean from expected error
            vi.spyOn(logger, "error").mockReturnValue(undefined);
            vi.spyOn(logger, "warn").mockReturnValue(undefined);

            mockAudioContext.decodeAudioData
                .mockImplementationOnce((buf: ArrayBuffer) => {
                    // The real decodeAudioData detaches the buffer it is handed, even when it fails.
                    structuredClone(buf, { transfer: [buf] });
                    return Promise.reject(new Error("test"));
                })
                .mockResolvedValueOnce(mockAudioBuffer);
            // Constructing a view over a detached buffer throws, which is what decodeOgg does first.
            vi.mocked(decodeOgg).mockImplementationOnce(async (audioBuffer: ArrayBuffer) => {
                expect(() => new Uint8Array(audioBuffer)).not.toThrow();
                return new ArrayBuffer(1);
            });

            const playback = new Playback(createOggOpusBuffer());

            await playback.prepare();

            expect(decodeOgg).toHaveBeenCalled();
            expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(2);
            expect(playback.currentState).toEqual(PlaybackState.Stopped);
        });

        it("does not try to re-decode audio", async () => {
            const playback = new Playback(createOggOpusBuffer());
            await playback.prepare();
            expect(playback.currentState).toEqual(PlaybackState.Stopped);

            await playback.prepare();

            // only called once in first prepare
            expect(mockAudioContext.decodeAudioData).toHaveBeenCalledTimes(1);
        });
    });

    describe("audio larger than 5mb or longer than 5 minutes", () => {
        // Anything over 5mb, longer than 5 minutes or which is not Ogg Opus is played through an
        // <audio /> element rather than a decoded buffer
        const largeBuffer = (): ArrayBuffer => new ArrayBuffer(5 * 1024 * 1024 + 1);

        let element: ReturnType<typeof mockAudioElement>;

        /**
         * A stand-in for the <audio /> element Playback creates. Assigning `src` resolves the load
         * the same way the browser does, and listeners registered on it can be fired by hand.
         */
        const mockAudioElement = () => {
            const listeners = new Map<string, Set<() => void | Promise<void>>>();
            const el = {
                duration: 42,
                currentTime: 0,
                onloadeddata: undefined as undefined | (() => void),
                onerror: undefined as undefined | (() => void),
                onabort: undefined as undefined | (() => void),
                // What assigning `src` does: load the media, fail to, or stay loading
                loadResult: "loaded" as "loaded" | "error" | "pending",
                removeAttribute: vi.fn(),
                // The browser fires abort when an element is told to load again
                load: vi.fn(() => el.onabort?.()),
                play: vi.fn().mockResolvedValue(undefined),
                pause: vi.fn(),
                remove: vi.fn(),
                addEventListener: vi.fn((type: string, cb: () => void) => {
                    if (!listeners.has(type)) listeners.set(type, new Set());
                    listeners.get(type)!.add(cb);
                }),
                removeEventListener: vi.fn((type: string, cb: () => void) => {
                    listeners.get(type)?.delete(cb);
                }),
                listenerCount: (type: string): number => listeners.get(type)?.size ?? 0,
                fire: async (type: string): Promise<void> => {
                    for (const cb of listeners.get(type) ?? []) await cb();
                },
            };
            Object.defineProperty(el, "src", {
                set() {
                    if (el.loadResult === "error") el.onerror?.();
                    else if (el.loadResult === "loaded") el.onloadeddata?.();
                },
            });
            return el;
        };

        beforeEach(() => {
            element = mockAudioElement();
            vi.spyOn(document, "createElement").mockReturnValue(element as unknown as HTMLElement);
            global.URL.createObjectURL = vi.fn().mockReturnValue("blob:audio");
            global.URL.revokeObjectURL = vi.fn();
            mockAudioContext.createMediaElementSource.mockClear().mockReturnValue(mockMediaElementSourceNode);
            mockMediaElementSourceNode.connect.mockClear();
        });

        afterEach(() => {
            vi.mocked(document.createElement).mockRestore();
        });

        it("stops when the media element ends", async () => {
            const playback = new Playback(largeBuffer());
            await playback.prepare();
            await playback.play();
            expect(playback.currentState).toEqual(PlaybackState.Playing);

            await element.fire("ended");

            expect(mockAudioContext.suspend).toHaveBeenCalled();
            expect(playback.currentState).toEqual(PlaybackState.Stopped);
            expect(playback.timeSeconds).toEqual(0);

            // Stopped by hand, the media element is stopped too and plays from the beginning next time
            await playback.play();
            element.currentTime = 12;
            element.pause.mockClear();
            await playback.stop();
            expect(element.pause).toHaveBeenCalled();
            expect(element.currentTime).toEqual(0);
        });

        it("does not play when paused while the media element is loading", async () => {
            element.loadResult = "pending";
            const playback = new Playback(largeBuffer());
            const prepared = playback.prepare();
            const played = playback.play();
            await vi.waitFor(() => expect(element.onloadeddata).toBeDefined());
            const paused = playback.pause();

            element.onloadeddata!();
            await Promise.all([prepared, played, paused]);

            expect(element.play).not.toHaveBeenCalled();
            expect(mockAudioContext.resume).not.toHaveBeenCalled();
            expect(playback.currentState).toEqual(PlaybackState.Stopped);
        });

        it("does not start playing when destroyed while the media element starts", async () => {
            const playback = new Playback(largeBuffer());
            await playback.prepare();
            const started = Promise.withResolvers<void>();
            element.play.mockReturnValueOnce(started.promise);
            const played = playback.play();
            await vi.waitFor(() => expect(element.play).toHaveBeenCalled());

            playback.destroy();
            // Unloading the media element makes its pending play() fail
            started.reject(new Error("The play() request was interrupted"));
            await played;

            expect(mockAudioContext.resume).not.toHaveBeenCalled();
            expect(playback.currentState).not.toEqual(PlaybackState.Playing);
        });

        it("stops listening to the media element once destroyed", async () => {
            const playback = new Playback(largeBuffer());
            await playback.prepare();
            await playback.play();
            expect(element.listenerCount("ended")).toEqual(1);

            playback.destroy();

            expect(element.listenerCount("ended")).toEqual(0);
            // The element is unloaded and no longer referenced
            expect(element.pause).toHaveBeenCalled();
            expect(element.removeAttribute).toHaveBeenCalledWith("src");
            expect(element.load).toHaveBeenCalled();
            expect(playback).toMatchObject({ element: undefined, source: undefined, buf: undefined });
            await vi.waitFor(() => expect(mockAudioContext.close).toHaveBeenCalled());
        });

        it.each([
            ["a long Ogg Opus file whose event declares a short duration", createOggOpusBuffer(30 * 60)],
            ["a small file which is not Ogg Opus", new ArrayBuffer(1024)],
            ["a long Ogg Opus file", createOggOpusBuffer(30 * 60)],
            ["a stereo Ogg Opus file which decodes to more than 5 minutes", createOggOpusBuffer(3 * 60, 3 * 60, 2)],
        ])("uses the media element for %s", async (_name, buffer) => {
            const playback = new Playback(buffer);
            playback.clockInfo.populatePlaceholdersFrom({
                getContent: () => ({ info: { duration: 10 * 1000 } }),
            } as unknown as MatrixEvent);
            await playback.prepare();

            expect(document.createElement).toHaveBeenCalledWith("AUDIO");
            expect(mockAudioContext.decodeAudioData).not.toHaveBeenCalled();
            // The media element has its own copy of the file
            expect(playback).toMatchObject({ buf: undefined });
        });

        it.each([
            ["the duration read from an Ogg Opus file", createOggOpusBuffer(40 * 60), 40 * 60],
            ["the duration of the event for another file", new ArrayBuffer(1024), 30 * 60],
        ])("uses %s when the media element reports an infinite one", async (_name, buffer, expected) => {
            element.duration = Infinity;
            const playback = new Playback(buffer);
            playback.clockInfo.populatePlaceholdersFrom({
                getContent: () => ({ info: { duration: 30 * 60 * 1000 } }),
            } as unknown as MatrixEvent);
            await playback.prepare();

            expect(playback.durationSeconds).toEqual(expected);

            // The time moves forward whether the clock was given a duration or kept the one of the event
            mockAudioContext.currentTime += 10;
            expect(playback.timeSeconds).toEqual(10);
            mockAudioContext.currentTime -= 10;
        });

        it("pauses the media element and plays it again after a seek", async () => {
            const playback = new Playback(largeBuffer());
            await playback.prepare();

            // A seek before the first play leaves the playback paused, not stopped
            await playback.skipTo(10);
            expect(playback.currentState).toEqual(PlaybackState.Paused);
            expect(element.currentTime).toEqual(10);
            expect(element.play).not.toHaveBeenCalled();

            await playback.play();
            expect(element.play).toHaveBeenCalledTimes(1);

            element.pause.mockClear();
            await playback.pause();
            expect(element.pause).toHaveBeenCalled();

            await playback.play();
            expect(element.play).toHaveBeenCalledTimes(2);
        });

        it("stops preparing when destroyed while the media element is loading", async () => {
            element.loadResult = "pending";
            const playback = new Playback(largeBuffer());
            const prepared = playback.prepare();

            playback.destroy();
            await prepared;

            expect(playback).toMatchObject({ element: undefined });
        });

        it.each([
            ["a large file", largeBuffer()],
            ["a small file which is not Ogg Opus", new ArrayBuffer(1024)],
            ["a long Ogg Opus file", createOggOpusBuffer(30 * 60)],
            ["a stereo Ogg Opus file which decodes to more than 5 minutes", createOggOpusBuffer(3 * 60, 3 * 60, 2)],
        ])("fails when the media element cannot load %s", async (_name, buffer) => {
            element.loadResult = "error";
            const playback = new Playback(buffer);

            await expect(playback.prepare()).rejects.toBeUndefined();
            expect(mockAudioContext.decodeAudioData).not.toHaveBeenCalled();
        });
    });
});
