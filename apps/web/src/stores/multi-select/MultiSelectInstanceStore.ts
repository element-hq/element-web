/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MatrixEvent, RoomEvent } from "matrix-js-sdk/src/matrix";

import { AsyncStoreWithClient } from "../AsyncStoreWithClient";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { type ActionPayload } from "../../dispatcher/payloads";
import { MultiSelect } from "./MultiSelect";

/**
 * Creates the {@link MultiSelect} instance for each timeline owner and keeps them coordinated:
 * - when one instance starts selecting, every other instance stops, so only one timeline selects at a time;
 * - it listens for deleted events once and tells the instances;
 * - on logout it stops every instance.
 *
 * Get it from `SDKContext` (`multiSelectInstanceStore`), which only creates it when the
 * `feature_multi_select_forward` Labs flag is on.
 */
export class MultiSelectInstanceStore extends AsyncStoreWithClient<Record<string, never>> {
    private readonly instances = new Set<MultiSelect>();

    public constructor() {
        super(defaultDispatcher, {});
    }

    /**
     * Create the instance for one timeline owner. The owner calls {@link MultiSelect.dispose} when it unmounts.
     */
    public create(): MultiSelect {
        const instance = new MultiSelect({
            onStarting: (starting) => this.stopAllExcept(starting),
            onDisposed: (disposed) => this.instances.delete(disposed),
        });
        this.instances.add(instance);
        return instance;
    }

    /** The instance that is selecting, if any. Only one can be. */
    public get activeInstance(): MultiSelect | null {
        for (const instance of this.instances) {
            if (instance.isActive) return instance;
        }
        return null;
    }

    protected async onReady(): Promise<void> {
        this.matrixClient?.on(RoomEvent.Redaction, this.onRedaction);
    }

    protected async onNotReady(): Promise<void> {
        this.matrixClient?.removeListener(RoomEvent.Redaction, this.onRedaction);
        this.stopAllExcept(null);
    }

    protected async onAction(payload: ActionPayload): Promise<void> {
        // Nothing to do: instances end when their owners unmount. Required by AsyncStoreWithClient.
    }

    private readonly onRedaction = (redaction: MatrixEvent): void => {
        const redactedId = redaction.getAssociatedId();
        if (!redactedId) return;
        for (const instance of this.instances) {
            instance.onEventDeleted(redactedId);
        }
    };

    private stopAllExcept(keep: MultiSelect | null): void {
        for (const instance of this.instances) {
            if (instance !== keep) instance.stop();
        }
    }
}
