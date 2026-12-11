/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, vi, beforeEach, type Mocked } from "vitest";
import { type MatrixEvent, type Room } from "matrix-js-sdk/src/matrix";

import { PlaybackQueue } from "./PlaybackQueue";
import { type Playback, PlaybackState } from "./Playback";
import { UPDATE_EVENT } from "../stores/AsyncStore";
import { MockedPlayback } from "./__mocks__";
import { SDKContextClass } from "../contexts/SDKContextClass";
import { PlaybackManager } from "./PlaybackManager";

describe("PlaybackQueue", () => {
    let playbackQueue: PlaybackQueue;
    let mockRoom: Mocked<Room>;

    beforeEach(() => {
        mockRoom = {
            getMember: vi.fn(),
        } as unknown as Mocked<Room>;
        playbackQueue = new PlaybackQueue(mockRoom, SDKContextClass.instance.roomViewStore);
    });

    it.each([
        [PlaybackState.Playing, true],
        [PlaybackState.Paused, true],
        [PlaybackState.Preparing, false],
        [PlaybackState.Decoding, false],
        [PlaybackState.Stopped, false],
    ])("should save (or not) the clock PlayBackState=%s expected=%s", (playbackState, expected) => {
        const mockEvent = {
            getId: vi.fn().mockReturnValue("$foo:bar"),
        } as unknown as Mocked<MatrixEvent>;
        const mockPlayback = new MockedPlayback(playbackState, 0, 0) as unknown as Mocked<Playback>;

        // Enqueue
        playbackQueue.unsortedEnqueue(mockEvent, mockPlayback);

        // Emit our clockInfo of 0, which will playbackQueue to save the state.
        mockPlayback.clockInfo.liveData.update([1]);

        // @ts-ignore
        expect(playbackQueue.clockStates.has(mockEvent.getId()!)).toBe(expected);
    });

    it("does call skipTo on playback if clock advances to 1s", () => {
        const mockEvent = {
            getId: vi.fn().mockReturnValue("$foo:bar"),
        } as unknown as Mocked<MatrixEvent>;
        const mockPlayback = new MockedPlayback(PlaybackState.Playing, 0, 0) as unknown as Mocked<Playback>;

        // Enqueue
        playbackQueue.unsortedEnqueue(mockEvent, mockPlayback);

        // Emit our clockInfo of 0, which will playbackQueue to save the state.
        mockPlayback.clockInfo.liveData.update([1]);

        // Fire an update event to say that we have stopped.
        // Note that Playback really emits an UPDATE_EVENT whenever state changes, the types are lies.
        mockPlayback.emit(UPDATE_EVENT as any, PlaybackState.Stopped);

        expect(mockPlayback.skipTo).toHaveBeenCalledWith(1);
    });

    it("should ignore the nullish clock state when loading", () => {
        const clockStates = new Map([
            ["a", 1],
            ["b", null],
            ["c", 3],
        ]);
        localStorage.setItem(
            `mx_voice_message_clocks_${mockRoom.roomId}`,
            JSON.stringify(Array.from(clockStates.entries())),
        );
        playbackQueue = new PlaybackQueue(mockRoom, SDKContextClass.instance.roomViewStore);

        // @ts-ignore
        expect(playbackQueue.clockStates.has("a")).toBe(true);
        // @ts-ignore
        expect(playbackQueue.clockStates.has("b")).toBe(false);
        // @ts-ignore
        expect(playbackQueue.clockStates.has("c")).toBe(true);
    });

    describe("with two voice messages", () => {
        const voiceMessage = (id: string): MatrixEvent =>
            ({
                getId: () => id,
                getType: () => "m.room.message",
                getContent: () => ({ "msgtype": "m.audio", "org.matrix.msc3245.voice": {}, "url": "mxc://a/b" }),
            }) as unknown as MatrixEvent;

        let first: MatrixEvent;
        let firstPlayback: MockedPlayback;
        let secondPlayback: MockedPlayback;

        beforeEach(() => {
            first = voiceMessage("$first");
            const second = voiceMessage("$second");
            mockRoom.getLiveTimeline = vi.fn().mockReturnValue({ getEvents: () => [first, second] });
            firstPlayback = new MockedPlayback(PlaybackState.Decoding, 30, 0);
            secondPlayback = new MockedPlayback(PlaybackState.Decoding, 30, 0);
            playbackQueue.unsortedEnqueue(first, firstPlayback as unknown as Playback);
            playbackQueue.unsortedEnqueue(second, secondPlayback as unknown as Playback);

            // Both get ready, and the first one plays
            firstPlayback.setState(PlaybackState.Stopped);
            secondPlayback.setState(PlaybackState.Stopped);
            firstPlayback.setState(PlaybackState.Playing);
            firstPlayback.liveData.update([4, 30]);
        });

        it("plays the next one when the one playing ends", () => {
            firstPlayback.setState(PlaybackState.Stopped);

            expect(secondPlayback.play).toHaveBeenCalled();
        });

        it("doesn't play the next one when another playback of the one playing gets ready", () => {
            // As the reply quote of the message, or its thread, makes one
            const pauseAllExcept = vi.spyOn(PlaybackManager.instance, "pauseAllExcept");
            const quotePlayback = new MockedPlayback(PlaybackState.Decoding, 30, 0);
            playbackQueue.unsortedEnqueue(first, quotePlayback as unknown as Playback);
            quotePlayback.setState(PlaybackState.Stopped);

            expect(secondPlayback.play).not.toHaveBeenCalled();
            expect(pauseAllExcept).not.toHaveBeenCalled();
            // It shows where the message got to
            expect(quotePlayback.skipTo).toHaveBeenCalledWith(4);

            // The message still plays the next one at its end
            firstPlayback.setState(PlaybackState.Stopped);
            expect(secondPlayback.play).toHaveBeenCalled();
        });

        it("picks up where the one playing was when it shows again, without playing the next one", () => {
            // Its view went away, as when the timeline is scrolled far from it, and a new one loads it again
            const shownAgain = new MockedPlayback(PlaybackState.Decoding, 30, 0);
            playbackQueue.unsortedEnqueue(first, shownAgain as unknown as Playback);
            shownAgain.setState(PlaybackState.Stopped);

            expect(shownAgain.skipTo).toHaveBeenCalledWith(4);
            expect(secondPlayback.play).not.toHaveBeenCalled();
        });
    });
});
