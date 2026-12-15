/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

function encodeBase64Url(bytes: Uint8Array): string {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/[=]+$/, "");
}

/**
 * Create a JSON Web Token signed with HMAC SHA-256 (HS256).
 *
 * @param payload - The claims to include in the token.
 * @param secret - The shared secret to sign the token with.
 * @returns The compact serialisation of the token.
 */
export async function signJwtHs256(payload: object, secret: string): Promise<string> {
    const encoder = new TextEncoder();
    const header = { alg: "HS256", typ: "JWT" };
    const signingInput = [header, payload]
        .map((part) => encodeBase64Url(encoder.encode(JSON.stringify(part))))
        .join(".");

    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
        "sign",
    ]);
    const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(signingInput));

    return `${signingInput}.${encodeBase64Url(new Uint8Array(signature))}`;
}
