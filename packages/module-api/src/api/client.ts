/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import type { Room } from "../models/Room";
import { type Watchable } from "./watchable";

/**
 * A to-device message sent through the current Matrix session.
 * @alpha
 */
export interface OutgoingToDeviceMessage {
    /** Matrix user that should receive the message. */
    readonly recipientUserId: string;
    /** A specific recipient device, or "*" to send to all of the user's devices. */
    readonly recipientDeviceId: string;
    /** Event type of the message. */
    readonly type: string;
    /** Message content. The caller owns any protocol fields, including correlation IDs. */
    readonly content: Record<string, unknown>;
}

/**
 * A to-device message received by the current Matrix session.
 * @alpha
 */
export interface IncomingToDeviceMessage {
    /** Event type of the message. */
    readonly type: string;
    /** Matrix user who sent the message. */
    readonly sender: string;
    /** Unvalidated message content; the caller must validate its protocol. */
    readonly content: unknown;
}

/**
 * Send messages through the current Matrix session and subscribe across sessions.
 * @alpha
 */
export interface ToDeviceApi {
    /**
     * Sends one message through the current Matrix session.
     *
     * Resolves when the send completes; it does not wait for a response.
     *
     * @param message - Recipient, event type, and content.
     */
    sendMessage(message: OutgoingToDeviceMessage): Promise<void>;

    /**
     * Listens for messages of one exact event type across Matrix sessions.
     *
     * Registration does not require an active session or a preceding send. Delivery pauses on logout and
     * resumes for the next session until the caller unsubscribes. Callers must clear session-specific state
     * when the profile changes.
     *
     * @param type - Event type to receive.
     * @param listener - Called with untrusted message data.
     * @returns An idempotent function that stops this listener.
     */
    onMessage(type: string, listener: (message: IncomingToDeviceMessage) => void): () => void;
}

/**
 * Make requests authenticated with the user's access token to a fixed set of origins.
 * Get one from {@link ClientApi.getClientRequestApi}.
 * @public
 */
export interface ClientRequestApi {
    /**
     * Perform a `fetch` with the user's access token added as an `Authorization: Bearer` header, returning the raw
     * {@link Response}.
     *
     * If the response is a 401 with a Matrix `M_UNKNOWN_TOKEN` error, the token is refreshed and the request is
     * retried.
     *
     * @param resource - The absolute URL to fetch. Its origin must be one of the permitted origins.
     * @param init - Options for the request. Must not set an `Authorization` header.
     * @returns The response, whatever its status code. Rejects if the origin isn't permitted, the user isn't logged
     * in, `init.headers` contains an `Authorization` header, the request could not be made, or the expired token
     * could not be refreshed.
     */
    doAuthenticatedRequest(resource: URL | string, init?: RequestInit): Promise<Response>;
}

/**
 * Modify account data stored on the homeserver.
 * @public
 */
export interface AccountDataApi {
    /**
     * Returns a watchable with account data for this event type.
     */
    get(eventType: string): Watchable<unknown>;
    /**
     * Set account data on the homeserver.
     */
    set(eventType: string, content: unknown): Promise<void>;
    /**
     * Changes the content of this event to be empty.
     */
    delete(eventType: string): Promise<void>;
}

/**
 * Describes an event that is about to be sent, for an {@link EventContentTransformCallback}.
 * @alpha Subject to change.
 */
export interface EventContentTransformInput {
    /**
     * The ID of the room the event is being sent to.
     */
    readonly roomId: string;
    /**
     * The type of the event, such as `m.room.message` or `m.reaction`. For encrypted events, this is the type from
     * before encryption.
     */
    readonly type: string;
    /**
     * The content that is about to be sent. Each transform gets its own copy, so it may be modified.
     */
    readonly content: Record<string, unknown>;
}

/**
 * A callback that can replace the content of an event before it is sent.
 *
 * It is called for every type of event, including reactions, which are not encrypted even in encrypted rooms. Check
 * the type if it should only apply to some of them.
 *
 * @param event - The event that is about to be sent.
 * @returns The content to send instead.
 * @alpha Subject to change.
 */
export type EventContentTransformCallback = (event: EventContentTransformInput) => Record<string, unknown>;

/**
 * Access some limited functionality from the SDK.
 * @public
 */
export interface ClientApi {
    /**
     * Send to the current session and subscribe to messages across sessions.
     * @alpha Subject to change.
     */
    readonly toDevice: ToDeviceApi;

    /**
     * Allows modules to modify aspects of the way the matrix-js-sdk client is created and configured.
     * @alpha Subject to change.
     */
    readonly creationManagement: ClientCreationManagementApi;

    /**
     * Use this to modify account data on the homeserver.
     */
    accountData: AccountDataApi;

    /**
     * Fetch room by id from SDK.
     * @param id - Id of the room to get
     * @returns Room object from SDK
     */
    getRoom: (id: string) => Room | null;

    /**
     * Get an API for making requests authenticated with the user's access token, limited to the given origins.
     *
     * **Warning:** every permitted origin receives the user's access token, which gives that server full access to
     * the user's account. Only permit servers you trust with it, such as the homeserver or your own backend.
     *
     * @param permittedOrigins - Origins (scheme, host and port, e.g. `https://matrix.example.org`) that requests may
     * be made to. Requests to any other origin are refused.
     * @returns The request API. It always uses the session that is current when a request is made, so it can be kept
     * across logout and login.
     */
    getClientRequestApi(permittedOrigins: Set<string>): ClientRequestApi;

    /**
     * Wait for the client to be started.
     * Resolves immediately if the client has already started. If the user logs out, the next call waits for the
     * client to start again.
     * @returns A promise that resolves once the client has started.
     */
    waitForClientStarted(): Promise<void>;

    /**
     * Register a transform for the content of outgoing events. It runs before encryption, so in encrypted rooms
     * its changes are encrypted.
     *
     * It does not run for state events, redactions, delayed events or sticky events, nor when an event is resent.
     *
     * Transforms run in the order they were registered, each receiving the result of the previous one. If one throws,
     * the event is not sent.
     *
     * This can be called before the user has logged in, and the transform stays registered across logout and login.
     *
     * @param transform - The transform to apply. See {@link EventContentTransformCallback}.
     * @returns A function that unregisters the transform.
     * @alpha Subject to change.
     */
    registerEventContentTransform(transform: EventContentTransformCallback): () => void;

    /**
     * Register a transform for the `m.room.encrypted` content of outgoing events, run after encryption. Use this to add
     * fields alongside the ciphertext.
     *
     * **Warning:** anything added here is **not** encrypted, so it is readable by the homeserver. Transforms should keep
     * the existing fields, without which recipients cannot decrypt the event.
     *
     * It does not run for state events, or for events which are sent unencrypted.
     *
     * Transforms run in the order they were registered, each receiving the result of the previous one. If one throws,
     * the event is not sent.
     *
     * This can be called before the user has logged in, and the transform stays registered across logout and login.
     *
     * @param transform - The transform to apply. See {@link EventContentTransformCallback}.
     * @returns A function that unregisters the transform.
     * @alpha Subject to change.
     */
    registerEncryptedEventContentTransform(transform: EventContentTransformCallback): () => void;
}

/**
 * Options for configuring experimental X.509 signature verification.
 * @public
 * @alpha
 */
export interface X509ClientInitOpts {
    /**
     * Optional PEM-formatted string that provides CA certificates. These will be used to check
     * X.509 signatures on user identities. Any user identity that has a valid signature according to the supplied
     * CAs will be considered verified, without any manual verification taking place.
     */
    userVerificationCaCertsPem?: string;

    /**
     * Optional async function for signing some data with an X.509 certificate. Used to sign
     * the user's identity so compatible clients will recognise this user as verified without manual verification
     * taking place. If you supply this you must also supply `x509Validity`.
     */
    signer?: X509SignFn;

    /**
     * Optional function returning the validity period of the X.509 certificate used for
     * signing, as the number of milliseconds since the Unix epoch. If you supply this you must also supply
     * `x509Signer`.
     */
    validity?: X509ValidityFn;
}

/**
 * The type of the user-provided JavaScript validity function that should
 * return the certificate's validity period in milliseconds since the Unix
 * epoch.
 *
 * The returned value must be a number representing the certificate's "not after"
 * time, in milliseconds since the Unix epoch.
 */
export type X509ValidityFn = () => number;

/**
 * The type of the user-provided JavaScript signer function for signing items
 * via X.509.
 *
 * The function is called with two arguments:
 *
 *  * a `Uint8Array` containing the raw data to be signed (typically an object
 *    serialised with canonical JSON).
 *  * an {@link X509SignOptions} instance.
 */
export type X509SignFn = (message: Uint8Array, options: X509SignFnOptions) => Promise<X509SignerResult>;

/**
 * A set of utility functions that are passed into the {@link X509SignFn}.
 */
export type X509SignFnOptions = {
    /**
     * Parse the given PEM-encoded certificate, and determine if it matches the
     * given User ID.
     *
     * Returns `false` for unparseable user IDs or certificates.
     */
    certMatchesUserId(user_id: string, certificate_pem: string): boolean;
};

/**
 * The result type for an {@link X509SignFn}.
 */
export type X509SignerResult = {
    /** The raw bytes of the digital signature, using the scheme specified in {@link signature_scheme}. */
    signature_bytes: Uint8Array;

    /**
     * The PEM-encoded certificate chain, starting with the device's own
     * certificate, followed by intermediate certificates.
     */
    certificate_chain: string;

    /**
     * The type of X.509 signature that was created. Must be "RsaPssSha512" since that is the only
     * supported signature scheme.
     */
    signature_scheme: "RsaPssSha512";
};

/**
 * Methods which manage aspects of the way the matrix-js-sdk Client is created and configured.
 * @public
 * @alpha
 */
export interface ClientCreationManagementApi {
    /**
     * Configure the crypto stack to use experimental X.509-based identity verification.
     * Successive calls are merged, so each caller need only supply the fields it owns.
     *
     * @param opts - Configuration for X.509. See {@link X509ClientInitOpts} for more details.
     */
    setX509ClientInitOpts(opts: X509ClientInitOpts): void;

    /**
     * Supply CA certificates used to check X.509 signatures on user identities.
     *
     * @param pem - PEM-formatted CA certificates, or null to supply none.
     *
     * @deprecated Use {@link ClientCreationManagementApi.setX509ClientInitOpts} instead, which also
     * carries the signing half. Retained so modules built against 1.17.0 and earlier keep working.
     */
    setUserVerificationCaCertsPem(pem: string | null): void;
}
