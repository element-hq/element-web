/*
Copyright 2024 New Vector Ltd.
Copyright 2021 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// oxlint-disable-next-line no-restricted-imports
import EventEmitter from "events";
import { SimpleObservable } from "matrix-widget-api";
import { logger } from "matrix-js-sdk/src/logger";
import { clamp } from "@element-hq/web-shared-components";

import { UPDATE_EVENT } from "../stores/AsyncStore";
import { arrayFastResample } from "../utils/arrays";
import { type IDestroyable } from "../utils/IDestroyable";
import { PlaybackClock } from "./PlaybackClock";
import { createAudioContext, decodeOgg } from "./compat";
import { DEFAULT_WAVEFORM, PLAYBACK_WAVEFORM_SAMPLES } from "./consts";
import { PlaybackEncoder } from "../PlaybackEncoder";
import { getOggOpusChannelCount, getOggOpusDurationSeconds } from "./oggOpusDuration";

export enum PlaybackState {
    Preparing = "preparing", // preparing to decode
    Decoding = "decoding",
    Stopped = "stopped", // no progress on timeline
    Paused = "paused", // some progress on timeline
    Playing = "playing", // active progress through timeline
}

const THUMBNAIL_WAVEFORM_SAMPLES = 100; // arbitrary: [30,120]

export interface PlaybackInterface {
    readonly currentState: PlaybackState;
    readonly liveData: SimpleObservable<number[]>;
    readonly timeSeconds: number;
    readonly durationSeconds: number;
    skipTo(timeSeconds: number): Promise<void>;
}

export class Playback extends EventEmitter implements IDestroyable, PlaybackInterface {
    /**
     * Stable waveform for representing a thumbnail of the media. Values are
     * guaranteed to be between zero and one, inclusive.
     */
    public readonly thumbnailWaveform: number[];

    private readonly context: AudioContext;
    private source?: AudioBufferSourceNode | MediaElementAudioSourceNode;
    private state = PlaybackState.Decoding;
    private audioBuf?: AudioBuffer;
    private element?: HTMLAudioElement;
    private resampledWaveform: number[];
    private waveformObservable = new SimpleObservable<number[]>();
    private readonly clock: PlaybackClock;
    private readonly fileSize: number;
    private destroyed = false;
    // The audio file. Undefined once the playback is destroyed.
    private buf?: ArrayBuffer;

    /**
     * Creates a new playback instance from a buffer.
     * @param {ArrayBuffer} buf The buffer containing the sound sample.
     * @param {number[]} seedWaveform Optional seed waveform to present until the proper waveform
     * can be calculated. Contains values between zero and one, inclusive.
     */
    public constructor(buf: ArrayBuffer, seedWaveform = DEFAULT_WAVEFORM) {
        super();
        // Capture the file size early as reading the buffer will result in a 0-length buffer left behind
        this.buf = buf;
        this.fileSize = buf.byteLength;
        this.context = createAudioContext();
        this.resampledWaveform = arrayFastResample(seedWaveform ?? DEFAULT_WAVEFORM, PLAYBACK_WAVEFORM_SAMPLES);
        this.thumbnailWaveform = arrayFastResample(seedWaveform ?? DEFAULT_WAVEFORM, THUMBNAIL_WAVEFORM_SAMPLES);
        this.waveformObservable.update(this.resampledWaveform);
        this.clock = new PlaybackClock(this.context);
    }

    /**
     * Size of the audio clip in bytes. May be zero if unknown. This is updated
     * when the playback goes through phase changes.
     */
    public get sizeBytes(): number {
        return this.fileSize;
    }

    /**
     * Stable waveform for the playback. Values are guaranteed to be between
     * zero and one, inclusive.
     */
    public get waveform(): number[] {
        return this.resampledWaveform;
    }

    public get waveformData(): SimpleObservable<number[]> {
        return this.waveformObservable;
    }

    public get clockInfo(): PlaybackClock {
        return this.clock;
    }

    public get liveData(): SimpleObservable<number[]> {
        return this.clock.liveData;
    }

    public get timeSeconds(): number {
        return this.clock.timeSeconds;
    }

    public get durationSeconds(): number {
        return this.clock.durationSeconds;
    }

    public get currentState(): PlaybackState {
        return this.state;
    }

    public get isPlaying(): boolean {
        return this.currentState === PlaybackState.Playing;
    }

    public emit(event: PlaybackState, ...args: any[]): boolean {
        this.state = event;
        super.emit(event, ...args);
        super.emit(UPDATE_EVENT, event, ...args);
        return true; // we don't ever care if the event had listeners, so just return "yes"
    }

    public destroy(): void {
        // Dev note: It's critical that we call stop() during cleanup to ensure that downstream callers
        // are aware of the final clock position before the user triggered an unload.
        // The audio context and decoded buffer are released here as the playback can outlive its
        // component
        this.destroyed = true;
        this.stop()
            .finally(() => this.context.close())
            .catch((e) => logger.warn("Failed to close audio context", e));
        this.releaseMedia();
        this.removeAllListeners();
        this.clock.destroy();
        this.waveformObservable.close();
    }

    /**
     * Drops every reference to the audio data: the source node, the decoded buffer, the input
     * buffer and the media element.
     */
    private releaseMedia(): void {
        // The source node keeps its own reference to the decoded buffer
        this.source?.disconnect();
        this.source?.removeEventListener("ended", this.onPlaybackEnd);
        this.source = undefined;
        this.audioBuf = undefined;
        this.buf = undefined;
        this.releaseElement();
    }

    /**
     * Unloads the media element and drops the reference to it.
     */
    private releaseElement(): void {
        if (!this.element) return;
        this.element.removeEventListener("ended", this.onPlaybackEnd);
        this.element.pause();
        URL.revokeObjectURL(this.element.src);
        // Removing the source and calling load() is what makes the element unload its media
        this.element.removeAttribute("src");
        this.element.load();
        this.element.remove();
        this.element = undefined;
    }

    public async prepare(): Promise<void> {
        // don't attempt to decode the media again
        // AudioContext.decodeAudioData detaches the array buffer it is given
        // meaning it cannot be re-read
        // A destroyed playback has released its buffer and must not load anything again
        const buf = this.buf;
        if (this.state !== PlaybackState.Decoding || this.destroyed || !buf) {
            return;
        }

        this.state = PlaybackState.Preparing;

        // The point where we use an audio element is fairly arbitrary, though we don't want
        // it to be too low. As of writing, voice messages want to show a waveform but audio
        // messages do not. Using an audio element means we can't show a waveform preview, so
        // we try to target the difference between a voice message file and large audio file.
        // Overall, the point of this is to avoid memory-related issues due to storing a massive
        // audio buffer in memory, as that can balloon to far greater than the input buffer's
        // byte length.
        // A long audio file but with a huge compression can still be a problem when decoded by taking too much memory.
        // The duration is read from the file as the one in the event is set by the sender and can be
        // wrong or missing. It can only be read from an Ogg Opus file, which is what a voice message
        // is. For any other file we cannot tell that decoding is safe, so the audio element is used too.
        const tooLarge = buf.byteLength > 5 * 1024 * 1024;
        // A large file uses the audio element whatever its duration, so it is not read
        const fileDuration = tooLarge ? undefined : getOggOpusDurationSeconds(buf);
        // The decoded audio takes memory for every channel, so 5 minutes of stereo count as 10
        const channelCount = getOggOpusChannelCount(buf);
        if (fileDuration === undefined || channelCount === undefined || fileDuration * channelCount > 5 * 60) {
            logger.log("Audio file too large or long: processing through <audio /> element");
            this.element = document.createElement("AUDIO") as HTMLAudioElement;
            const deferred = Promise.withResolvers<unknown>();
            this.element.onloadeddata = deferred.resolve;
            this.element.onerror = deferred.reject;
            // Fired when destroy() unloads the element before it has loaded. Without it we would wait forever.
            this.element.onabort = deferred.resolve;
            this.element.src = URL.createObjectURL(new Blob([buf]));
            // The element reads the file from the blob, a second copy is of no use
            this.buf = undefined;
            try {
                await deferred.promise; // make sure the audio element is ready for us
            } catch (e) {
                this.releaseElement();
                if (this.destroyed) return;
                // The file is not decoded instead: it is here because decoding it is not safe
                throw e;
            }
        } else {
            // decodeAudioData detaches the buffer it is given, so the copy the fallback needs has
            // to be taken before we call it rather than inside the error handler.
            const fallbackBuf = buf.slice(0);
            try {
                this.audioBuf = await this.context.decodeAudioData(buf);
            } catch (e) {
                // Decoding fails when destroy() closes the context. Nothing was loaded, and
                // there is no point in trying the fallback.
                if (this.destroyed) return;
                logger.error("Error decoding recording:", e);
                logger.warn("Trying to re-encode to WAV instead...");

                try {
                    // This error handler is largely for Safari, which doesn't support Opus/Ogg very well.
                    const wav = await decodeOgg(fallbackBuf);
                    this.audioBuf = await this.context.decodeAudioData(wav);
                } catch (e) {
                    // Nobody is left to show the error to
                    if (this.destroyed) return;
                    logger.error("Error decoding recording:", e);
                    throw e;
                }
            }

            // Update the waveform to the real waveform once we have channel data to use. We don't
            // exactly trust the user-provided waveform to be accurate...
            // A destroyed playback has nothing to show it on.
            if (!this.destroyed) {
                this.resampledWaveform = await PlaybackEncoder.instance.getPlaybackWaveform(
                    this.audioBuf.getChannelData(0),
                );
            }
        }

        // destroy() ran while we were loading: release what was loaded since then
        if (this.destroyed) {
            this.releaseMedia();
            return;
        }

        this.waveformObservable.update(this.resampledWaveform);

        this.clock.flagLoadTime(); // must happen first because setting the duration fires a clock update
        // An audio element reports an infinite duration for a file without a duration header. The
        // duration read from the file is used instead or, without one, the clock keeps the one it has.
        const loadedDuration = this.element?.duration ?? this.audioBuf!.duration;
        const duration = Number.isFinite(loadedDuration) ? loadedDuration : fileDuration;
        if (duration !== undefined) this.clock.durationSeconds = duration;

        // Signal that we're not decoding anymore. This is done last to ensure the clock is updated for
        // when the downstream callers try to use it.
        this.emit(PlaybackState.Stopped); // signal that we're not decoding anymore
    }

    private onPlaybackEnd = async (): Promise<void> => {
        await this.context.suspend();
        this.emit(PlaybackState.Stopped);
        this.clock.flagStop();
    };

    /**
     * Waits for a call made on the audio context or the media element. Both fail when destroy()
     * closes or unloads them during the call, which is not an error.
     * @param call The pending call
     * @returns false if the playback was destroyed meanwhile, the caller has nothing left to do
     */
    private async finishUnlessDestroyed(call: Promise<unknown>): Promise<boolean> {
        try {
            await call;
        } catch (e) {
            if (!this.destroyed) throw e;
        }
        return !this.destroyed;
    }

    public async play(): Promise<void> {
        if (this.destroyed) return; // the audio is released and the context closed
        // We can't restart a buffer source, so we need to create a new one if we hit the end
        if (this.state === PlaybackState.Stopped) {
            this.disconnectSource();
            this.makeNewSourceBuffer();
            if (!this.element) (this.source as AudioBufferSourceNode).start();
        }
        // The media element is paused by pause(), and by skipTo() before the first play
        if (this.element && !(await this.finishUnlessDestroyed(this.element.play()))) return;

        // We use the context suspend/resume functions because it allows us to pause a source
        // node, but that still doesn't help us when the source node runs out (see above).
        if (!(await this.finishUnlessDestroyed(this.context.resume()))) return;
        this.clock.flagStart();
        this.emit(PlaybackState.Playing);
    }

    private disconnectSource(): void {
        if (this.element) return; // leave connected, we can (and must) re-use it
        this.source?.disconnect();
        this.source?.removeEventListener("ended", this.onPlaybackEnd);
    }

    private makeNewSourceBuffer(): void {
        if (this.element && this.source) return; // leave connected, we can (and must) re-use it

        if (this.element) {
            this.source = this.context.createMediaElementSource(this.element);
            // A MediaElementAudioSourceNode is not a scheduled source node and never emits "ended",
            // so the media element has to be listened to instead. Without this, playback of a large
            // file never returns to Stopped and the clock keeps running past the end of the clip.
            this.element.addEventListener("ended", this.onPlaybackEnd);
        } else {
            this.source = this.context.createBufferSource();
            this.source.buffer = this.audioBuf ?? null;
            this.source.addEventListener("ended", this.onPlaybackEnd);
        }

        this.source.connect(this.context.destination);
    }

    public async pause(): Promise<void> {
        // Suspending the context does not stop the media element, it would keep moving forward
        this.element?.pause();
        await this.context.suspend();
        this.emit(PlaybackState.Paused);
    }

    public stop(): Promise<void> {
        return this.onPlaybackEnd();
    }

    public async toggle(): Promise<void> {
        if (this.isPlaying) await this.pause();
        else await this.play();
    }

    public async skipTo(timeSeconds: number): Promise<void> {
        if (this.destroyed) return; // the audio is released and the context closed
        // Dev note: this function talks a lot about clock desyncs. There is a clock running
        // independently to the audio context and buffer so that accurate human-perceptible
        // time can be exposed. The PlaybackClock class has more information, but the short
        // version is that we need to line up the useful time (clip position) with the context
        // time, and avoid as many deviations as possible as otherwise the user could see the
        // wrong time, and we stop playback at the wrong time, etc.

        timeSeconds = clamp(timeSeconds, 0, this.clock.durationSeconds);

        // Track playing state so we don't cause seeking to start playing the track.
        const isPlaying = this.isPlaying;

        if (isPlaying) {
            // Pause first so we can get an accurate measurement of time
            if (!(await this.finishUnlessDestroyed(this.context.suspend()))) return;
        }

        // We can't simply tell the context/buffer to jump to a time, so we have to
        // start a whole new buffer and start it from the new time offset.
        const now = this.context.currentTime;
        this.disconnectSource();
        this.makeNewSourceBuffer();

        // We have to resync the clock because it can get confused about where we're
        // at in the audio clip.
        this.clock.syncTo(now, timeSeconds);

        // Always start the source to queue it up. We have to do this now (and pause
        // quickly if we're not supposed to be playing) as otherwise the clock can desync
        // when it comes time to the user hitting play. After a couple jumps, the user
        // will have desynced the clock enough to be about 10-15 seconds off, while this
        // keeps it as close to perfect as humans can perceive.
        if (this.element) {
            this.element.currentTime = timeSeconds;
        } else {
            (this.source as AudioBufferSourceNode).start(now, timeSeconds);
        }

        // Dev note: it's critical that the code gap between `this.source.start()` and
        // `this.pause()` is as small as possible: we do not want to delay *anything*
        // as that could cause a clock desync, or a buggy feeling as a single note plays
        // during seeking.

        if (isPlaying) {
            // If we were playing before, continue the context so the clock doesn't desync.
            await this.finishUnlessDestroyed(this.context.resume());
        } else {
            // As mentioned above, we'll have to pause the clip if we weren't supposed to
            // be playing it just yet. If we didn't have this, the audio clip plays but all
            // the states will be wrong: clock won't advance, pause state doesn't match the
            // blaring noise leaving the user's speakers, etc.
            //
            // Also as mentioned, if the code gap is small enough then this should be
            // executed immediately after the start time, leaving no feasible time for the
            // user's speakers to play any sound.
            await this.finishUnlessDestroyed(this.pause());
        }
    }
}
