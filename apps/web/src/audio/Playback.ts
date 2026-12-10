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

// The last decoding started by a prepare(), which the next one waits for. A timeline full of voice
// messages then decodes them one at a time, rather than holding all the decoded audio at once.
let lastPrepareDecoding: Promise<unknown> = Promise.resolve();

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
    // The audio file. It is kept to decode it each time it is played, which costs far less memory
    // than keeping the decoded audio. Undefined once the playback is destroyed, or once the media
    // element has it.
    private buf?: ArrayBuffer;
    // The call to prepare(), shared by every caller
    private preparing?: Promise<void>;
    // Resolved by destroy(), for what must not wait for a destroyed playback
    private readonly destroying = Promise.withResolvers<void>();
    // The last call to play(), pause(), stop() or skipTo(). Each one waits for the previous one to
    // end: they all wait for the audio context, and would leave it in the wrong state if mixed.
    private lastCall: Promise<unknown> = Promise.resolve();
    // Number of calls to play(), pause() and stop(), and the number of the last pause() or stop().
    // A play() called before it does not start.
    private callCount = 0;
    private lastHaltCall = 0;
    private pendingPlayCount = 0;
    // The position of a seek made while the decoded audio was released, to start the next play from
    private resumeSeconds?: number;

    /**
     * Creates a new playback instance from a buffer.
     * @param {ArrayBuffer} buf The buffer containing the sound sample.
     * @param {number[]} seedWaveform Optional seed waveform to present until the proper waveform
     * can be calculated. Contains values between zero and one, inclusive.
     */
    public constructor(buf: ArrayBuffer, seedWaveform = DEFAULT_WAVEFORM) {
        super();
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

    /**
     * Whether play() was called and has not finished yet, as the audio may have to be decoded first.
     * Pausing the playback meanwhile keeps it from playing.
     */
    public get isStarting(): boolean {
        return this.pendingPlayCount > 0;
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
        this.destroying.resolve();
        // Not stop(): it would wait for the calls in progress
        this.end()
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

    /**
     * Loads the audio. It is only done once, whatever the number of calls.
     */
    public prepare(): Promise<void> {
        this.preparing ??= this.load();
        return this.preparing;
    }

    private async load(): Promise<void> {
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
        let loadedDuration: number | undefined;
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
            // The element is gone if destroy() ran while it was loading
            loadedDuration = this.element?.duration;
        } else {
            // The audio is only decoded to read its waveform and its duration. It is not kept: it
            // is decoded again when played.
            const decoding = lastPrepareDecoding.then(async () => {
                const audioBuf = await this.decode();
                if (!audioBuf) return undefined;
                // Update the waveform to the real waveform once we have channel data to use. We don't
                // exactly trust the user-provided waveform to be accurate...
                this.resampledWaveform = await PlaybackEncoder.instance.getPlaybackWaveform(audioBuf.getChannelData(0));
                return audioBuf.duration;
            });
            // A failure must not keep the next playbacks from decoding, nor a playback which was destroyed
            lastPrepareDecoding = Promise.race([decoding.catch(() => {}), this.destroying.promise]);
            loadedDuration = await decoding;
        }

        // destroy() ran while we were loading: release what was loaded since then
        if (this.destroyed || loadedDuration === undefined) {
            this.releaseMedia();
            return;
        }

        this.waveformObservable.update(this.resampledWaveform);

        this.clock.flagLoadTime(); // must happen first because setting the duration fires a clock update
        // An audio element reports an infinite duration for a file without a duration header. The
        // duration read from the file is used instead or, without one, the clock keeps the one it has.
        const duration = Number.isFinite(loadedDuration) ? loadedDuration : fileDuration;
        if (duration !== undefined) this.clock.durationSeconds = duration;

        // Signal that we're not decoding anymore. This is done last to ensure the clock is updated for
        // when the downstream callers try to use it.
        this.emit(PlaybackState.Stopped); // signal that we're not decoding anymore
    }

    /**
     * Decodes the audio file.
     * @returns The decoded audio, or undefined if the playback was destroyed meanwhile
     */
    private async decode(): Promise<AudioBuffer | undefined> {
        const buf = this.buf;
        if (this.destroyed || !buf) return undefined;

        let audioBuf: AudioBuffer;
        try {
            // decodeAudioData detaches the buffer it is given, so it is given a copy
            audioBuf = await this.context.decodeAudioData(buf.slice(0));
        } catch (e) {
            // Decoding fails when destroy() closes the context. There is no point in trying the fallback.
            if (this.destroyed) return undefined;
            logger.error("Error decoding recording:", e);
            logger.warn("Trying to re-encode to WAV instead...");

            try {
                // This error handler is largely for Safari, which doesn't support Opus/Ogg very well.
                // decodeOgg detaches its buffer too.
                const wav = await decodeOgg(buf.slice(0));
                audioBuf = await this.context.decodeAudioData(wav);
            } catch (e) {
                // Nobody is left to show the error to
                if (this.destroyed) return undefined;
                logger.error("Error decoding recording:", e);
                throw e;
            }
        }
        return this.destroyed ? undefined : audioBuf;
    }

    /**
     * Whether prepare() has ended. Before that there is nothing to play, pause or stop.
     */
    private get isPrepared(): boolean {
        return this.state !== PlaybackState.Decoding && this.state !== PlaybackState.Preparing;
    }

    /**
     * Whether the audio is played from a decoded buffer which was released.
     */
    private get isDecodedAudioReleased(): boolean {
        return !this.element && !this.audioBuf;
    }

    /**
     * Waits for prepare().
     * @returns false if there is nothing to play: the playback was destroyed or could not be prepared
     */
    private async waitUntilPrepared(): Promise<boolean> {
        try {
            await this.prepare();
        } catch {
            // The caller of prepare() is the one told about it
        }
        return !this.destroyed && this.isPrepared;
    }

    /**
     * Runs a call once the previous ones have ended.
     * @param call The call to run
     */
    private inOrder<T>(call: () => Promise<T>): Promise<T> {
        const result = this.lastCall.then(call);
        this.lastCall = result.catch(() => {});
        return result;
    }

    private onPlaybackEnd = (): Promise<void> => {
        const source = this.source;
        return this.inOrder(async () => {
            // A seek made meanwhile gave it more to play
            if (this.source !== source || this.element?.ended === false) return;
            await this.end();
        });
    };

    private async end(): Promise<void> {
        // The media element does not stop with the context, and the next play starts from the beginning
        if (this.element) {
            this.element.pause();
            this.element.currentTime = 0;
        }
        if (!(await this.finishUnlessDestroyed(this.context.suspend()))) return;
        this.resumeSeconds = undefined;
        // The decoded audio is only kept while playing or paused. It is released before the event
        // is sent, as a listener can make the playback load it again.
        if (!this.element) {
            this.disconnectSource();
            this.source = undefined;
            this.audioBuf = undefined;
        }
        this.emit(PlaybackState.Stopped);
        this.clock.flagStop();
    }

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

    public play(): Promise<void> {
        const call = ++this.callCount;
        this.pendingPlayCount++;
        return this.inOrder(() => this.start(call)).finally(() => this.pendingPlayCount--);
    }

    /**
     * @param call The number of the call to play()
     */
    private async start(call: number): Promise<void> {
        // Paused or stopped since play() was called: it is not expected to play anymore
        const isCancelled = (): boolean => this.lastHaltCall > call;
        if (isCancelled() || !(await this.waitUntilPrepared()) || isCancelled()) return;
        if (this.isDecodedAudioReleased) {
            try {
                this.audioBuf = await this.decode();
            } catch {
                // Already logged. It stays stopped: the callers do not expect play() to fail.
                return;
            }
            if (!this.audioBuf) return; // destroyed meanwhile
            if (isCancelled()) {
                // It is not kept without being played
                this.audioBuf = undefined;
                return;
            }
        }

        // We can't restart a buffer source, so we need to create a new one if we hit the end.
        // There is none either if the decoded audio was released while paused.
        if (this.state === PlaybackState.Stopped || !this.source) {
            this.disconnectSource();
            this.makeNewSourceBuffer();
            if (!this.element) {
                const source = this.source as AudioBufferSourceNode;
                if (this.resumeSeconds === undefined) {
                    source.start();
                } else {
                    const now = this.context.currentTime;
                    source.start(now, this.resumeSeconds);
                    this.clock.syncTo(now, this.resumeSeconds);
                }
            }
        }
        this.resumeSeconds = undefined;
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

    public pause(): Promise<void> {
        this.lastHaltCall = ++this.callCount;
        // A stopped playback has nothing to pause: this call only kept a play() from starting
        return this.inOrder(async () => (this.state === PlaybackState.Stopped ? undefined : this.suspend()));
    }

    private async suspend(): Promise<void> {
        // Being paused would make prepare() believe that it has nothing to load
        if (!this.isPrepared) return;
        // Suspending the context does not stop the media element, it would keep moving forward
        this.element?.pause();
        if (!(await this.finishUnlessDestroyed(this.context.suspend()))) return;
        this.emit(PlaybackState.Paused);
    }

    public stop(): Promise<void> {
        this.lastHaltCall = ++this.callCount;
        // Being stopped would make prepare() believe that it has nothing to load
        return this.inOrder(async () => (this.isPrepared ? this.end() : undefined));
    }

    public async toggle(): Promise<void> {
        if (this.isPlaying || this.isStarting) await this.pause();
        else await this.play();
    }

    public skipTo(timeSeconds: number): Promise<void> {
        return this.inOrder(() => this.seek(timeSeconds));
    }

    private async seek(timeSeconds: number): Promise<void> {
        if (!(await this.waitUntilPrepared())) return;
        // Dev note: this function talks a lot about clock desyncs. There is a clock running
        // independently to the audio context and buffer so that accurate human-perceptible
        // time can be exposed. The PlaybackClock class has more information, but the short
        // version is that we need to line up the useful time (clip position) with the context
        // time, and avoid as many deviations as possible as otherwise the user could see the
        // wrong time, and we stop playback at the wrong time, etc.

        timeSeconds = clamp(timeSeconds, 0, this.clock.durationSeconds);

        // Track playing state so we don't cause seeking to start playing the track.
        const isPlaying = this.isPlaying;

        if (this.isDecodedAudioReleased) {
            // Never while playing. The audio is not decoded only to be kept without being played:
            // the position is kept for the next play instead.
            this.resumeSeconds = timeSeconds;
            this.clock.syncTo(this.context.currentTime, timeSeconds);
            await this.suspend();
            return;
        }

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
            // It pauses when it reaches its end, which a seek made at that time does not undo
            if (isPlaying && this.element.paused && !(await this.finishUnlessDestroyed(this.element.play()))) return;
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
            await this.suspend();
        }
    }
}
