/*
Copyright 2024 New Vector Ltd.
Copyright 2020 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * Copy plaintext to user's clipboard
 * It will overwrite user's selection range
 * In certain browsers it may only work if triggered by a user action or may ask user for permissions
 * Tries to use new async clipboard API if available
 * @param text the plaintext to put in the user's clipboard
 * @returns true if the text was copied
 */
export async function copyPlainTextToClipboard(text: string): Promise<boolean> {
    try {
        if (navigator?.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        } else {
            const textArea = document.createElement("textarea");
            textArea.value = text;

            // Avoid scrolling to bottom
            textArea.style.top = "0";
            textArea.style.left = "0";
            textArea.style.position = "fixed";

            document.body.appendChild(textArea);
            const selection = document.getSelection()!;
            const range = document.createRange();
            range.selectNode(textArea);
            selection.removeAllRanges();
            selection.addRange(range);

            const successful = document.execCommand("copy");
            selection.removeAllRanges();
            document.body.removeChild(textArea);
            return successful;
        }
    } catch (e) {
        console.error("copyPlainTextToClipboard failed", e);
    }
    return false;
}

/**
 * Copy formatted text to the user's clipboard, as HTML plus a plaintext alternative.
 * The application the user pastes into picks the format it understands.
 * Falls back to {@link copyPlainTextToClipboard} when the browser cannot write rich content
 * (no `ClipboardItem`, no `clipboard.write`, or the write is refused).
 * In certain browsers it may only work if triggered by a user action or may ask user for permissions
 * @param html the HTML to put in the user's clipboard
 * @param plain the plaintext to put in the user's clipboard alongside the HTML
 * @returns true if either the rich or the plaintext copy succeeded
 */
export async function copyRichTextToClipboard(html: string, plain: string): Promise<boolean> {
    try {
        if (typeof ClipboardItem !== "undefined" && navigator?.clipboard?.write) {
            const item = new ClipboardItem({
                "text/html": new Blob([html], { type: "text/html" }),
                "text/plain": new Blob([plain], { type: "text/plain" }),
            });
            await navigator.clipboard.write([item]);
            return true;
        }
    } catch (e) {
        console.warn("copyRichTextToClipboard failed, falling back to plaintext", e);
    }
    return copyPlainTextToClipboard(plain);
}
