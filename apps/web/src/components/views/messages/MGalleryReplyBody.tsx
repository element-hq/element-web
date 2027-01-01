/*
Copyright 2026 discoltk

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX } from "react";

import { type IBodyProps } from "./IBodyProps";
import { TextualBodyFactory } from "./TextualBodyFactory";
import { getGalleryItems, hasGalleryCaption } from "../../../utils/media/galleryEvents";
import { _t } from "../../../languageHandler";

/**
 * Compact body for a gallery message quoted in a reply: its caption, or its number of items when it has none.
 */
export function MGalleryReplyBody(props: Readonly<IBodyProps>): JSX.Element {
    const content = props.mxEvent.getContent();
    if (hasGalleryCaption(content)) return <TextualBodyFactory {...props} />;

    const count = getGalleryItems(content)?.length ?? 0;
    return (
        <div className="mx_MTextBody mx_EventTile_content" ref={props.ref} id={props.id}>
            {_t("event_preview|m.gallery", { count })}
        </div>
    );
}
