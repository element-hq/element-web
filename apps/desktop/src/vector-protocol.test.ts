/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { expect, describe, it, vi, afterEach } from "vitest";
import { protocol } from "electron";
import path from "node:path";

import { registerVectorProtocol, registerVectorSchemeAsPrivileged, VECTOR_SCHEME } from "./vector-protocol.js";

vi.mock("electron", () => ({
    protocol: {
        registerSchemesAsPrivileged: vi.fn(),
        registerSource: vi.fn(),
    },
}));

afterEach(() => {
    vi.clearAllMocks();
});

describe("registerVectorSchemeAsPrivileged", () => {
    it("should register the vector scheme as standard, secure and fetchable", () => {
        registerVectorSchemeAsPrivileged();

        expect(protocol.registerSchemesAsPrivileged).toHaveBeenCalledWith([
            {
                scheme: "vector",
                privileges: {
                    standard: true,
                    secure: true,
                    supportFetchAPI: true,
                },
            },
        ]);
    });
});

describe("registerVectorProtocol", () => {
    const webappPath = path.resolve("/opt/Element/resources/webapp.asar");

    it("should serve only vector://vector/webapp/ from the webapp path", () => {
        registerVectorProtocol(webappPath);

        expect(protocol.registerSource).toHaveBeenCalledWith(VECTOR_SCHEME, {
            routes: [
                {
                    match: { host: "vector", path: "/webapp/" },
                    source: { type: "directory", root: webappPath },
                },
            ],
        });
    });

    it("should strip the trailing separator added by getAsarPath", () => {
        registerVectorProtocol(webappPath + "/");

        const [, source] = vi.mocked(protocol.registerSource).mock.calls[0];
        expect(source.routes[0].source.root).toEqual(webappPath);
    });
});
