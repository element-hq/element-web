/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { signJwtHs256 } from "./signJwt";

describe("signJwtHs256", () => {
    it("creates the same token as jsrsasign did", async () => {
        const payload = {
            iss: "jitsi.example.org",
            sub: "jitsi.example.org",
            aud: "https://jitsi.example.org",
            room: "*",
            context: {
                matrix: { token: "tok", room_id: "!room:example.org", server_name: "example.org" },
                // Non-ASCII characters check the payload is UTF-8 encoded
                user: { avatar: "mxc://example.org/abc", name: "Zoë 🦊" },
            },
        };

        // Generated with `KJUR.jws.JWS.sign("HS256", JSON.stringify(header), JSON.stringify(payload), "notused")`
        await expect(signJwtHs256(payload, "notused")).resolves.toBe(
            "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9." +
                "eyJpc3MiOiJqaXRzaS5leGFtcGxlLm9yZyIsInN1YiI6ImppdHNpLmV4YW1wbGUub3JnIiwiYXVkIjoiaHR0cHM6Ly9qaXRzaS5leGFtcGxlLm9yZyIsInJvb20iOiIqIiwiY29udGV4dCI6eyJtYXRyaXgiOnsidG9rZW4iOiJ0b2siLCJyb29tX2lkIjoiIXJvb206ZXhhbXBsZS5vcmciLCJzZXJ2ZXJfbmFtZSI6ImV4YW1wbGUub3JnIn0sInVzZXIiOnsiYXZhdGFyIjoibXhjOi8vZXhhbXBsZS5vcmcvYWJjIiwibmFtZSI6Ilpvw6sg8J-miiJ9fX0." +
                "Zsrl4d8bIZ0z0ex3PtkO3ryqPw6UddPePV-PoBh4sdg",
        );
    });
});
