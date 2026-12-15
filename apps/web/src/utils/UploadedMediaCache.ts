/*
Copyright 2026 hayaksi1

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * An in-memory cache of the files this client uploaded during this session, keyed by the mxc URI
 * the content repository handed back, so that rendering the resulting event does not have to
 * download bytes we are still holding.
 *
 * Entries must hold their bytes in memory, which the {@link InMemoryBlob} type enforces. A file picked
 * from disk is only a reference to that file, which browsers either refuse to read or read the new
 * contents of once the file changes on disk.
 *
 * Pruning is first in, first out. A `Map` iterates in insertion order, so the entries cached
 * longest ago are dropped first, one at a time, until the incoming blob fits within
 * `MAX_CACHED_BYTES`. Reading an entry does not renew it, and a blob larger than the whole budget
 * is never cached at all — it would evict everything else only to be evicted itself.
 */

const MAX_CACHED_BYTES = 64 * 1024 * 1024;

declare const inMemory: unique symbol;

/**
 * A Blob whose bytes are held in memory rather than read from a file on disk. Create one with
 * {@link inMemoryBlob}; a `File`, or any other `Blob`, does not satisfy this type.
 */
export type InMemoryBlob = Blob & { readonly [inMemory]: true };

/**
 * Wrap bytes already read into memory as a Blob which may be cached.
 *
 * This takes raw bytes rather than a Blob because `new Blob([file])` still refers to the file on disk.
 *
 * @param data - The bytes to wrap.
 * @param type - The MIME type of the bytes.
 */
export function inMemoryBlob(data: ArrayBuffer, type: string): InMemoryBlob {
    return new Blob([data], { type }) as InMemoryBlob;
}

const cache = new Map<string, InMemoryBlob>();
let cachedBytes = 0;

/**
 * Whether a file of the given size is small enough to be cached at all.
 *
 * @param size - The size of the file in bytes.
 */
export function fitsUploadedMediaCache(size: number): boolean {
    return size <= MAX_CACHED_BYTES;
}

/**
 * Remember the plaintext of a file this client has just uploaded.
 *
 * @param mxcUrl - The mxc URI the content repository returned for the upload.
 * @param blob - The unencrypted contents that were uploaded.
 */
export function cacheUploadedMedia(mxcUrl: string, blob: InMemoryBlob): void {
    if (!fitsUploadedMediaCache(blob.size)) return;
    for (const key of cache.keys()) {
        if (cachedBytes + blob.size <= MAX_CACHED_BYTES) break;
        forgetUploadedMedia(key);
    }
    cache.set(mxcUrl, blob);
    cachedBytes += blob.size;
}

/**
 * Look up the plaintext of a file this client uploaded earlier in the session.
 *
 * @param mxcUrl - The mxc URI to look up.
 * @returns The uploaded contents, or undefined if this client did not upload them or they have
 *     since been evicted.
 */
export function queryUploadedMediaCache(mxcUrl: string | null | undefined): Blob | undefined {
    return mxcUrl ? cache.get(mxcUrl) : undefined;
}

/**
 * Drop one entry from the cache.
 *
 * @param mxcUrl - The mxc URI to forget.
 */
export function forgetUploadedMedia(mxcUrl: string): void {
    const entry = cache.get(mxcUrl);
    if (!entry) return;
    cache.delete(mxcUrl);
    cachedBytes -= entry.size;
}

/**
 * Drop everything, for when the session ends.
 */
export function clearUploadedMediaCache(): void {
    cache.clear();
    cachedBytes = 0;
}
