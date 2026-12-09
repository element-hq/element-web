/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// Stub Worker, which happy-dom lacks: workers do not run under test
if (globalThis.Worker === undefined) {
    globalThis.Worker = class Worker extends EventTarget {
        public onmessage: ((event: MessageEvent) => void) | null = null;
        public onmessageerror: ((event: MessageEvent) => void) | null = null;
        public onerror: ((event: ErrorEvent) => void) | null = null;
        public postMessage(): void {
            // Nothing runs the worker, so messages to it go nowhere
        }
        public terminate(): void {
            // Nothing runs the worker, so there is nothing to stop
        }
    };
}

// Stub ResizeObserver
if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
    };
}
