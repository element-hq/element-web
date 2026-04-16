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
 * A callback that can modify event content before it is sent.
 *
 * @alpha
 * @param roomId - The ID of the room the event is being sent to.
 * @param content - The event content that is about to be sent. May be mutated in place.
 * @returns The (possibly modified) event content to send.
 */
export type EventContentTransformCallback = (
    roomId: string,
    content: Record<string, unknown>,
) => Record<string, unknown>;

/**
 * A callback that unregisters the transform when called.
 */
export type UnregisterTransformCallback = () => void;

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
     * Wait for the client to be started.
     * Resolves immediately if the client has already started. If the user logs out, the next call waits for the
     * client to start again.
     * @returns A promise that resolves once the client has started.
     */
    waitForClientStarted(): Promise<void>;

    /**
     * Download the body of an `mxc://` URI via the authenticated media
     * endpoint, returning the raw text. Use for small text/JSON/XML media
     * (e.g. policy files) referenced by state events.
     */
    downloadMxc: (mxcUrl: string) => Promise<string>;

    /**
     * Upload content to the media repository, returning the mxc:// URI.
     *
     * @param content - The content to upload (Blob or File).
     * @param contentType - The MIME type of the content (e.g. "application/xml").
     * @returns The mxc:// URI of the uploaded content.
     */
    uploadContent: (content: Blob | File, contentType?: string) => Promise<string>;

    /**
     * Send a state event to a room.
     *
     * @param roomId - The room to send the event to.
     * @param eventType - The type of state event.
     * @param content - The event content.
     * @param stateKey - The state key (defaults to "").
     */
    sendStateEvent: (
        roomId: string,
        eventType: string,
        content: Record<string, unknown>,
        stateKey?: string,
    ) => Promise<void>;

    /**
     * Adds a callback to transform event content before it is sent.
     * Multiple callbacks will be applied in registration order.
     *
     * @param transform - A callback that receives and returns event content (see {@link EventContentTransformCallback}).
     * @returns A function that unregisters this transform when called.
     */
    registerEventContentTransform(transform: EventContentTransformCallback): UnregisterTransformCallback;

    /**
     * Adds a callback to transform the unencrypted envelope of encrypted events before they are sent.
     * This allows modules to add fields to the outer `m.room.encrypted` event content alongside the ciphertext.
     * Multiple callbacks will be applied in registration order.
     *
     * @param transform - A callback that receives and returns event content (see {@link EventContentTransformCallback}).
     * @returns A function that unregisters this transform when called.
     */
    registerEncryptedEventContentTransform(transform: EventContentTransformCallback): UnregisterTransformCallback;

    /**
     * Returns a promise that resolves when the client is available.
     * Use this to wait for the client to be ready if you're running some code
     * early in the app lifecycle.
     */
    waitForClient(): Promise<void>;
    /**
     * Query the homeserver's advertised capabilities.
     * Wraps GET /_matrix/client/v3/capabilities.
     *
     * @returns The `capabilities` object from the server response.
     */
    getCapabilities(): Promise<Record<string, unknown>>;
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
    signer?: (item: Uint8Array) => Promise<{
        signature_bytes: Uint8Array;
        certificate_chain: string;
        signature_scheme: "RsaPssSha512";
    }>;

    /**
     * Optional function returning the validity period of the X.509 certificate used for
     * signing, as the number of milliseconds since the Unix epoch. If you supply this you must also supply
     * `x509Signer`.
     */
    validity?: () => number;
}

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
