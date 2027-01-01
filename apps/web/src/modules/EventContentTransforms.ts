/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import type { EventContentTransformCallback } from "@element-hq/element-web-module-api";
import type { MatrixClient } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

type Registration = {
    readonly transform: EventContentTransformCallback;
    /** Removes the transform from the client it was last registered with, if any. */
    detach?: () => void;
};

/**
 * Keeps modules' event content transforms registered with the current client, across logout and login.
 */
export class EventContentTransforms {
    private readonly registrations = new Set<Registration>();
    private client: MatrixClient | null = null;

    /**
     * @param attach - Registers a transform with the given client, returning a function which unregisters it.
     */
    public constructor(
        private readonly attach: (client: MatrixClient, transform: EventContentTransformCallback) => () => void,
    ) {}

    /**
     * Register a transform with the current client, if any, and all future ones.
     * @returns A function that unregisters the transform.
     */
    public register(transform: EventContentTransformCallback): () => void {
        const registration: Registration = { transform: wrapTransform(transform) };
        this.registrations.add(registration);
        if (this.client) registration.detach = this.attach(this.client, registration.transform);

        return () => {
            this.registrations.delete(registration);
            registration.detach?.();
            registration.detach = undefined;
        };
    }

    /**
     * Set the current client, or null when logged out, and register all transforms with it.
     *
     * They are deliberately left registered with the previous client: it may still be sending an event, which must not
     * go out without them.
     */
    public setClient(client: MatrixClient | null): void {
        if (client === this.client) return;
        this.client = client;
        if (!client) return;
        for (const registration of this.registrations) {
            registration.detach = this.attach(client, registration.transform);
        }
    }
}

/**
 * Wrap a module's transform, so that:
 *  - it gets its own copy of the content. The caller may use the same object again, for example to forward a message to
 *    several rooms, so a transform which modified it could leak changes meant for one room into another.
 *  - any error is logged, so that it is clear that a module is why the event was not sent.
 */
function wrapTransform(transform: EventContentTransformCallback): EventContentTransformCallback {
    return (event) => {
        try {
            return transform({ ...event, content: structuredClone(event.content) });
        } catch (e) {
            logger.error("A module's event content transform failed, so the event will not be sent", e);
            throw e;
        }
    };
}
