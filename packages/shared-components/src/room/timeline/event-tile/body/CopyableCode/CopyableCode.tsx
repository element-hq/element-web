/*
Copyright 2026 Rick van Hattem

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, type MouseEvent, useEffect, useState } from "react";
import { CheckIcon, CopyIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import { Tooltip } from "@vector-im/compound-web";

import { useI18n } from "../../../../../core/i18n/i18nContext";
import styles from "./CopyableCode.module.css";

/** How long the result of a copy stays visible, in milliseconds. */
const RESULT_DURATION_MS = 2000;

/** Props for {@link CopyableCode}. */
export interface CopyableCodeProps {
    /** The text to copy. */
    code: string;
    /** The code as written in the message. */
    children: string;
    /** Copies the text, and tells whether that worked. */
    onCopy: (code: string) => Promise<boolean>;
    /**
     * Whether to render a button for keyboard users and screen readers. Without one, only a click on the text copies.
     * @default true
     */
    hasButton?: boolean;
}

/**
 * A number or code in the text of a message that can be copied with a click.
 *
 * It looks like the text around it until the pointer or the keyboard focus is on it.
 */
export function CopyableCode({ code, children, onCopy, hasButton = true }: Readonly<CopyableCodeProps>): JSX.Element {
    const { translate: _t } = useI18n();
    // An object, so that a second copy with the same outcome shows its result for the full time as well.
    const [result, setResult] = useState<{ copied: boolean }>();

    useEffect(() => {
        if (!result) return;
        const timer = setTimeout(() => setResult(undefined), RESULT_DURATION_MS);
        return () => clearTimeout(timer);
    }, [result]);

    const copy = async (): Promise<void> => setResult({ copied: await onCopy(code) });

    const onTextClick = (event: MouseEvent<HTMLElement>): void => {
        if ((event.target as Element).closest("button")) return;
        // The end of a drag or a double click that selects text is a click as well.
        if (window.getSelection()?.isCollapsed !== false) void copy();
    };

    let outcome: string | undefined;
    if (result) outcome = result.copied ? _t("timeline|copyable_code|copied") : _t("timeline|copyable_code|failed");
    const icon = result?.copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />;

    return (
        <Tooltip description={outcome ?? _t("timeline|copyable_code|hint")} aria-live="polite">
            {/* The code stays plain text, so it can be selected. Keyboard users have the button. */}
            {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events */}
            <span className={styles.code} onClick={onTextClick}>
                <span>{children}</span>
                {hasButton ? (
                    <button
                        type="button"
                        className={styles.icon}
                        aria-label={outcome ?? _t("timeline|copyable_code|copy", { code: children })}
                        onClick={copy}
                    >
                        {icon}
                    </button>
                ) : (
                    <span className={styles.icon}>{icon}</span>
                )}
            </span>
        </Tooltip>
    );
}
