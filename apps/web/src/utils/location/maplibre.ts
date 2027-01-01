/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// The app's single entry point to maplibre-gl, so the worker URL is always set before any map is created.
// oxlint bans value imports of maplibre-gl everywhere else; import this module instead.

// oxlint-disable-next-line no-restricted-imports -- this is the wrapper the rule points to
import { setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

// maplibre v6 derives its worker URL from `import.meta.url`, which does not survive bundling. Have Vite build the
// worker on its own and point maplibre at it.
setWorkerUrl(workerUrl);

// oxlint-disable-next-line no-restricted-imports -- this is the wrapper the rule points to
export * from "maplibre-gl";
