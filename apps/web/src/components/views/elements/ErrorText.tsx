/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, type PropsWithChildren } from "react";

/**
 * Shows preformatted error text, such as the string form of a thrown error, in a monospace font.
 *
 * Spaces and line breaks in the text are kept, but long lines wrap at the edge of the container
 * (even in the middle of a word) rather than overflowing it.
 *
 * @example
 * ```tsx
 * <ErrorText>{String(error)}</ErrorText>
 * ```
 */
export function ErrorText({ children }: PropsWithChildren): JSX.Element {
    return <pre className="mx_ErrorText">{children}</pre>;
}
