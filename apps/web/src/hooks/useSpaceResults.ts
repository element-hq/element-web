/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { type Room, RoomType, type HierarchyRoom } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { RoomHierarchy } from "matrix-js-sdk/src/room-hierarchy";

import { MatrixClientPeg } from "../MatrixClientPeg";
import QueryMatcher from "../autocomplete/QueryMatcher";

export const useSpaceResults = (space: Room | undefined, query: string): [HierarchyRoom[], boolean] => {
    const [rooms, setRooms] = useState<HierarchyRoom[]>([]);
    const [hierarchy, setHierarchy] = useState<RoomHierarchy>();

    const resetHierarchy = useCallback(() => {
        setHierarchy(space ? new RoomHierarchy(space, 50) : undefined);
    }, [space]);
    useEffect(resetHierarchy, [resetHierarchy]);

    useEffect(() => {
        if (!space || !hierarchy) return; // nothing to load

        let unmounted = false;

        (async (): Promise<void> => {
            // oxlint-disable-next-line no-unmodified-loop-condition
            while (hierarchy?.canLoadMore && !unmounted && space === hierarchy.root) {
                await hierarchy.load();
                if (hierarchy.canLoadMore) void hierarchy.load(); // start next load so that the loading attribute is right
                setRooms(hierarchy.rooms!);
            }
        })();

        return () => {
            unmounted = true;
        };
    }, [space, hierarchy]);

    // Built when more rooms load rather than on every search, so that the names are only prepared once
    const matcher = useMemo(
        () =>
            new QueryMatcher<HierarchyRoom>(rooms, {
                keys: ["name", "canonical_alias"],
                matchAllWords: true,
            }),
        [rooms],
    );

    const results = useMemo(() => {
        const cli = MatrixClientPeg.safeGet();
        // Rooms containing the whole query come first
        const matches = query.trim() ? matcher.match(query) : rooms;
        return matches.filter(
            (room) =>
                room.room_type !== RoomType.Space &&
                cli.getRoom(room.room_id)?.getMyMembership() !== KnownMembership.Join,
        );
    }, [rooms, matcher, query]);

    return [results, hierarchy?.loading ?? false];
};
