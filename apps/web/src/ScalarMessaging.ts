/*
Copyright 2018-2024 New Vector Ltd.
Copyright 2017 Vector Creations Ltd
Copyright 2016 OpenMarket Ltd

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// TODO: Generify the name of this and all components within - it's not just for scalar.

/*
Listens for incoming postMessage requests from the integration manager's iframe, while the integration manager is open.
Requests from any other frame or origin, or about any other room, are ignored.
The following API is exposed:
{
    action: "invite" | "membership_state" | "bot_options" | "set_bot_options" | etc... ,
    room_id: $ROOM_ID,
    user_id: $USER_ID
    // additional request fields
}

The complete request object is returned to the caller with an additional "response" key like so:
{
    action: "invite" | "membership_state" | "bot_options" | "set_bot_options",
    room_id: $ROOM_ID,
    user_id: $USER_ID,
    // additional request fields
    response: { ... }
}

The "action" determines the format of the request and response. All actions can return an error response.
An error response is a "response" object which consists of a sole "error" key to indicate an error.
They look like:
{
    error: {
        message: "Unable to invite user into room.",
        _error: <Original Error Object>
    }
}
The "message" key should be a human-friendly string.

ACTIONS
=======
All actions can return an error response instead of the response outlined below.

invite
------
Invites a user into a room. The request will no-op if the user is already joined OR invited to the room.

Request:
 - room_id is the room to invite the user into.
 - user_id is the user ID to invite.
 - No additional fields.
Response:
{
    success: true
}
Example:
{
    action: "invite",
    room_id: "!foo:bar",
    user_id: "@invitee:bar",
    response: {
        success: true
    }
}

kick
------
Kicks a user from a room. The request will no-op if the user is not in the room.

Request:
 - room_id is the room to kick the user from.
 - user_id is the user ID to kick.
 - reason is an optional string for the kick reason
Response:
{
    success: true
}
Example:
{
    action: "kick",
    room_id: "!foo:bar",
    user_id: "@target:example.org",
    reason: "Removed from room",
    response: {
        success: true
    }
}

set_bot_options
---------------
Set the m.room.bot.options state event for a bot user.

Request:
 - room_id is the room to send the state event into.
 - user_id is the user ID of the bot who you're setting options for.
 - "content" is an object consisting of the content you wish to set.
Response:
{
    success: true
}
Example:
{
    action: "set_bot_options",
    room_id: "!foo:bar",
    user_id: "@bot:bar",
    content: {
        default_option: "alpha"
    },
    response: {
        success: true
    }
}

get_membership_count
--------------------
Get the number of joined users in the room.

Request:
 - room_id is the room to get the count in.
Response:
78
Example:
{
    action: "get_membership_count",
    room_id: "!foo:bar",
    response: 78
}

can_send_event
--------------
Check if the client can send the given event into the given room. If the client
is unable to do this, an error response is returned instead of 'response: false'.

Request:
 - room_id is the room to do the check in.
 - event_type is the event type which will be sent.
 - is_state is true if the event to be sent is a state event.
Response:
true
Example:
{
    action: "can_send_event",
    is_state: false,
    event_type: "m.room.message",
    room_id: "!foo:bar",
    response: true
}

set_widget
----------
Set a new widget in the room. Clobbers based on the ID.

Request:
 - `room_id` (String) is the room to set the widget in.
 - `widget_id` (String) is the ID of the widget to add (or replace if it already exists).
   It can be an arbitrary UTF8 string and is purely for distinguishing between widgets.
 - `url` (String) is the URL that clients should load in an iframe to run the widget.
   All widgets must have a valid URL. If the URL is `null` (not `undefined`), the
   widget will be removed from the room.
 - `type` (String) is the type of widget, which is provided as a hint for matrix clients so they
   can configure/lay out the widget in different ways. All widgets must have a type.
 - `name` (String) is an optional human-readable string about the widget.
 - `data` (Object) is some optional data about the widget, and can contain arbitrary key/value pairs.
 - `avatar_url` (String) is some optional mxc: URI pointing to the avatar of the widget.
Response:
{
    success: true
}
Example:
{
    action: "set_widget",
    room_id: "!foo:bar",
    widget_id: "abc123",
    url: "http://widget.url",
    type: "example",
    response: {
        success: true
    }
}

get_widgets
-----------
Get a list of all widgets in the room. The response is an array
of state events.

Request:
 - `room_id` (String) is the room to get the widgets in.
Response:
[
    {
        // TODO: Enable support for m.widget event type (https://github.com/vector-im/element-web/issues/13111)
        type: "im.vector.modular.widgets",
        state_key: "wid1",
        content: {
            type: "grafana",
            url: "https://grafanaurl",
            name: "dashboard",
            data: {key: "val"}
        }
        room_id: "!foo:bar",
        sender: "@alice:localhost"
    }
]
Example:
{
    action: "get_widgets",
    room_id: "!foo:bar",
    response: [
        {
            // TODO: Enable support for m.widget event type (https://github.com/vector-im/element-web/issues/13111)
            type: "im.vector.modular.widgets",
            state_key: "wid1",
            content: {
                type: "grafana",
                url: "https://grafanaurl",
                name: "dashboard",
                data: {key: "val"}
            }
            room_id: "!foo:bar",
            sender: "@alice:localhost"
        }
    ]
}

membership_state AND bot_options
--------------------------------
Get the content of the "m.room.member" or "m.room.bot.options" state event respectively.

NB: Whilst this API is basically equivalent to getStateEvent, we specifically do not
    want external entities to be able to query any state event for any room, hence the
    restrictive API outlined here.

Request:
 - room_id is the room which has the state event.
 - user_id is the state_key parameter which in both cases is a user ID (the member or the bot).
 - No additional fields.
Response:
 - The event content. If there is no state event, the "response" key should be null.
Example:
{
    action: "membership_state",
    room_id: "!foo:bar",
    user_id: "@somemember:bar",
    response: {
        membership: "join",
        displayname: "Bob",
        avatar_url: null
    }
}

get_open_id_token
-----------------
Get an openID token for the current user session.
Request: No parameters
Response:
 - The openId token object as described in https://spec.matrix.org/v1.2/client-server-api/#post_matrixclientv3useruseridopenidrequest_token

send_event
----------
Sends an event in a room.

Request:
 - type is the event type to send.
 - state_key is the state key to send. Omitted if not a state event.
 - content is the event content to send.

Response:
 - room_id is the room ID where the event was sent.
 - event_id is the event ID of the event which was sent.

read_events
-----------
Read events from a room.

Request:
 - type is the event type to read.
 - state_key is the state key to read, or `true` to read all events of the type. Omitted if not a state event.

Response:
 - events: Array of events. If none found, this will be an empty array.

*/

import { type IContent, type MatrixEvent, type IEvent, type StateEvents } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { logger } from "matrix-js-sdk/src/logger";

import { MatrixClientPeg } from "./MatrixClientPeg";
import Modal from "./Modal";
import { IntegrationManagerInviteDialog } from "./components/views/dialogs/IntegrationManagerInviteDialog";
import dis from "./dispatcher/dispatcher";
import WidgetUtils from "./utils/WidgetUtils";
import { _t } from "./languageHandler";
import { IntegrationManagers } from "./integrations/IntegrationManagers";
import { Kind } from "./integrations/IntegrationManagerInstance";
import { WidgetType } from "./widgets/WidgetType";
import { objectClone } from "./utils/objects";
import { EffectiveMembership, getEffectiveMembership } from "./utils/membership";
import { SDKContextClass } from "./contexts/SDKContextClass";
import { inviteSharesHistory } from "./utils/room/inviteSharesHistory";
import { isValidUserId } from "./UserAddress";

enum Action {
    CloseScalar = "close_scalar",
    GetWidgets = "get_widgets",
    SetWidget = "set_widget",
    JoinRulesState = "join_rules_state",
    SetPlumbingState = "set_plumbing_state",
    GetMembershipCount = "get_membership_count",
    GetRoomEncryptionState = "get_room_enc_state",
    CanSendEvent = "can_send_event",
    MembershipState = "membership_state",
    invite = "invite",
    Kick = "kick",
    BotOptions = "bot_options",
    SetBotOptions = "set_bot_options",
    SetBotPower = "set_bot_power",
    GetOpenIdToken = "get_open_id_token",
    SendEvent = "send_event",
    ReadEvents = "read_events",
}

function sendResponse(event: MessageEvent, res: any): void {
    const data = objectClone(event.data);
    data.response = res;
    // @ts-ignore
    event.source.postMessage(data, event.origin);
}

function sendError(event: MessageEvent, msg: string, nestedError?: Error): void {
    logger.error("Action:" + event.data.action + " failed with message: " + msg);
    const data = objectClone(event.data);
    data.response = {
        error: {
            message: msg,
        },
    };
    if (nestedError) {
        data.response.error._error = nestedError;
    }
    // @ts-ignore
    event.source.postMessage(data, event.origin);
}

/**
 * Checks that the user ID in a request is a well-formed Matrix user ID, replying with an error if it is not.
 * The integration manager may be hostile, so this stops it from showing the user a misleading ID, such as one
 * with bidirectional override characters.
 */
function checkUserId(event: MessageEvent, userId: unknown): userId is string {
    if (isValidUserId(userId)) return true;
    sendError(event, _t("scalar|error_invalid_user_id"));
    return false;
}

// Whether the user is being asked to confirm an invite, during which further invites are refused
let invitePending = false;

async function inviteUser(event: MessageEvent, roomId: string, userId: string): Promise<void> {
    if (!checkUserId(event, userId)) return;
    logger.log(`Received request to invite ${userId} into room ${roomId}`);
    const client = MatrixClientPeg.get();
    if (!client) {
        sendError(event, _t("widget|error_need_to_be_logged_in"));
        return;
    }
    const room = client.getRoom(roomId);
    if (!room) {
        sendError(event, _t("scalar|error_room_unknown"));
        return;
    }

    // if they are already invited or joined we can resolve immediately.
    const member = room.getMember(userId);
    if (
        member &&
        ([KnownMembership.Join, KnownMembership.Invite] as Array<string | undefined>).includes(member.membership)
    ) {
        sendResponse(event, {
            success: true,
        });
        return;
    }

    // Inviting can share the room's encrypted history with the invitee, and the integration manager may not be one
    // the user chose, so the user confirms every invite. Only one is asked about at a time, so that a manager
    // cannot bury the user in prompts.
    if (invitePending) {
        sendError(event, _t("scalar|error_invite_pending"));
        return;
    }
    invitePending = true;
    let confirmed = false;
    let invited: Promise<unknown> | undefined;
    try {
        while (!confirmed) {
            const { finished } = Modal.createDialog(IntegrationManagerInviteDialog, { client, room, userId });
            const [answer, warnedSharesHistory] = await finished;
            if (!answer) break;

            // The homeserver can change the room's history visibility while the dialog is open, and the SDK decides
            // whether to share history as `invite()` starts. So check, with no await before `invite()`, that the user
            // was warned if history will be shared, and otherwise ask again, now with the warning.
            if (!warnedSharesHistory && inviteSharesHistory(client.getRoom(roomId))) {
                logger.warn(`History of ${roomId} became shared while confirming an invite; asking again`);
                continue;
            }
            confirmed = true;
            invited = client.invite(roomId, userId);
        }
    } finally {
        invitePending = false;
    }
    if (!confirmed) {
        sendError(event, _t("scalar|error_invite_declined"));
        return;
    }

    try {
        await invited;
        sendResponse(event, {
            success: true,
        });
    } catch (err) {
        sendError(event, _t("widget|error_need_invite_permission"), err as Error);
    }
}

function kickUser(event: MessageEvent, roomId: string, userId: string): void {
    logger.log(`Received request to kick ${userId} from room ${roomId}`);
    const client = MatrixClientPeg.get();
    if (!client) {
        sendError(event, _t("widget|error_need_to_be_logged_in"));
        return;
    }
    const room = client.getRoom(roomId);
    if (room) {
        // if they are already not in the room we can resolve immediately.
        const member = room.getMember(userId);
        if (!member || getEffectiveMembership(member.membership!) === EffectiveMembership.Leave) {
            sendResponse(event, {
                success: true,
            });
            return;
        }
    }

    const reason = event.data.reason;
    client
        .kick(roomId, userId, reason)
        .then(() => {
            sendResponse(event, {
                success: true,
            });
        })
        .catch((err) => {
            sendError(event, _t("widget|error_need_kick_permission"), err);
        });
}

/**
 * Whether a request comes from the integration manager set in this app's config.
 *
 * Only that manager is one the deployment chose. The homeserver can make the user's client use any other manager, by
 * way of the user's account data or its well-known file.
 */
function isFromConfiguredManager(event: MessageEvent): boolean {
    const configured = IntegrationManagers.sharedInstance()
        .getOrderedManagers()
        .find((manager) => manager.kind === Kind.Config);
    try {
        return !!configured && new URL(configured.uiUrl).origin === event.origin;
    } catch {
        return false;
    }
}

function setWidget(event: MessageEvent, roomId: string | null): void {
    const client = MatrixClientPeg.safeGet();
    const widgetId = event.data.widget_id;
    let widgetType = event.data.type;
    const widgetUrl = event.data.url;
    const widgetName = event.data.name; // optional
    const widgetData = event.data.data; // optional
    const widgetAvatarUrl = event.data.avatar_url; // optional
    const userWidget = event.data.userWidget;

    // both adding/removing widgets need these checks
    if (!widgetId || widgetUrl === undefined) {
        sendError(event, _t("scalar|error_create"), new Error("Missing required widget fields."));
        return;
    }

    if (widgetUrl !== null) {
        // if url is null it is being deleted, don't need to check name/type/etc
        // check types of fields
        if (widgetName !== undefined && typeof widgetName !== "string") {
            sendError(event, _t("scalar|error_create"), new Error("Optional field 'name' must be a string."));
            return;
        }
        if (widgetData !== undefined && !(widgetData instanceof Object)) {
            sendError(event, _t("scalar|error_create"), new Error("Optional field 'data' must be an Object."));
            return;
        }
        if (widgetAvatarUrl !== undefined && typeof widgetAvatarUrl !== "string") {
            sendError(event, _t("scalar|error_create"), new Error("Optional field 'avatar_url' must be a string."));
            return;
        }
        if (typeof widgetType !== "string") {
            sendError(event, _t("scalar|error_create"), new Error("Field 'type' must be a string."));
            return;
        }
        if (typeof widgetUrl !== "string") {
            sendError(event, _t("scalar|error_create"), new Error("Field 'url' must be a string or null."));
            return;
        }
    }

    // convert the widget type to a known widget type
    widgetType = WidgetType.fromString(widgetType);

    // A widget the user adds using the integration manager this app is configured with is one they chose to add, so
    // they need not be asked whether to load it. Widgets added by any other manager are asked about.
    if (widgetUrl !== null && isFromConfiguredManager(event) && (userWidget || roomId)) {
        SDKContextClass.instance.widgetPermissionStore.markCreatedLocally(
            { id: widgetId, type: widgetType.preferred, url: widgetUrl, data: widgetData },
            userWidget ? undefined : roomId!,
        );
    }

    if (userWidget) {
        WidgetUtils.setUserWidget(client, widgetId, widgetType, widgetUrl, widgetName, widgetData)
            .then(() => {
                sendResponse(event, {
                    success: true,
                });

                dis.dispatch({ action: "user_widget_updated" });
            })
            .catch((e) => {
                sendError(event, _t("scalar|error_create"), e);
            });
    } else {
        // Room widget
        if (!roomId) {
            sendError(event, _t("scalar|error_missing_room_id"));
            return;
        }
        WidgetUtils.setRoomWidget(
            client,
            roomId,
            widgetId,
            widgetType,
            widgetUrl,
            widgetName,
            widgetData,
            widgetAvatarUrl,
        ).then(
            () => {
                sendResponse(event, {
                    success: true,
                });
            },
            (err) => {
                sendError(event, _t("scalar|error_send_request"), err);
            },
        );
    }
}

function getWidgets(event: MessageEvent, roomId: string | null): void {
    const client = MatrixClientPeg.get();
    if (!client) {
        sendError(event, _t("widget|error_need_to_be_logged_in"));
        return;
    }
    let widgetStateEvents: Partial<IEvent>[] = [];

    if (roomId) {
        const room = client.getRoom(roomId);
        if (!room) {
            sendError(event, _t("scalar|error_room_unknown"));
            return;
        }
        // XXX: This gets the raw event object (I think because we can't
        // send the MatrixEvent over postMessage?)
        widgetStateEvents = WidgetUtils.getRoomWidgets(room).map((ev) => ev.event);
    }

    // Add user widgets (not linked to a specific room)
    const userWidgets = WidgetUtils.getUserWidgetsArray(client);
    widgetStateEvents = widgetStateEvents.concat(userWidgets);

    sendResponse(event, widgetStateEvents);
}

async function getRoomEncState(event: MessageEvent, roomId: string): Promise<void> {
    const client = MatrixClientPeg.get();
    if (!client) {
        sendError(event, _t("widget|error_need_to_be_logged_in"));
        return;
    }
    const room = client.getRoom(roomId);
    if (!room) {
        sendError(event, _t("scalar|error_room_unknown"));
        return;
    }
    const roomIsEncrypted = Boolean(await client.getCrypto()?.isEncryptionEnabledInRoom(roomId));

    sendResponse(event, roomIsEncrypted);
}

function setPlumbingState(event: MessageEvent, roomId: string, status: string): void {
    if (typeof status !== "string") {
        throw new Error("Plumbing state status should be a string");
    }
    logger.log(`Received request to set plumbing state to status "${status}" in room ${roomId}`);
    const client = MatrixClientPeg.get();
    if (!client) {
        sendError(event, _t("widget|error_need_to_be_logged_in"));
        return;
    }
    client.sendStateEvent(roomId, "m.room.plumbing", { status: status }).then(
        () => {
            sendResponse(event, {
                success: true,
            });
        },
        (err) => {
            sendError(event, err.message ? err.message : _t("scalar|error_send_request"), err);
        },
    );
}

function setBotOptions(event: MessageEvent, roomId: string, userId: string): void {
    logger.log(`Received request to set options for bot ${userId} in room ${roomId}`);
    const client = MatrixClientPeg.get();
    if (!client) {
        sendError(event, _t("widget|error_need_to_be_logged_in"));
        return;
    }
    client.sendStateEvent(roomId, "m.room.bot.options", event.data.content, "_" + userId).then(
        () => {
            sendResponse(event, {
                success: true,
            });
        },
        (err) => {
            sendError(event, err.message ? err.message : _t("scalar|error_send_request"), err);
        },
    );
}

async function setBotPower(
    event: MessageEvent,
    roomId: string,
    userId: string,
    level: number,
    ignoreIfGreater?: boolean,
): Promise<void> {
    if (!(Number.isInteger(level) && level >= 0)) {
        sendError(event, _t("scalar|error_power_level_invalid"));
        return;
    }

    logger.log(`Received request to set power level to ${level} for bot ${userId} in room ${roomId}.`);
    const client = MatrixClientPeg.get();
    if (!client) {
        sendError(event, _t("widget|error_need_to_be_logged_in"));
        return;
    }

    try {
        const powerLevels = await client.getStateEvent(roomId, "m.room.power_levels", "");

        // If the PL is equal to or greater than the requested PL, ignore.
        if (ignoreIfGreater === true) {
            // As per https://matrix.org/docs/spec/client_server/r0.6.0#m-room-power-levels
            const currentPl = powerLevels.users?.[userId] ?? powerLevels.users_default ?? 0;
            if (currentPl >= level) {
                return sendResponse(event, {
                    success: true,
                });
            }
        }
        await client.setPowerLevel(roomId, userId, level);
        return sendResponse(event, {
            success: true,
        });
    } catch (err) {
        const error = err instanceof Error ? err : undefined;
        sendError(event, error?.message ?? _t("scalar|error_send_request"), error);
    }
}

function getMembershipState(event: MessageEvent, roomId: string, userId: string): void {
    logger.log(`membership_state of ${userId} in room ${roomId} requested.`);
    returnStateEvent(event, roomId, "m.room.member", userId);
}

function getJoinRules(event: MessageEvent, roomId: string): void {
    logger.log(`join_rules of ${roomId} requested.`);
    returnStateEvent(event, roomId, "m.room.join_rules", "");
}

function botOptions(event: MessageEvent, roomId: string, userId: string): void {
    logger.log(`bot_options of ${userId} in room ${roomId} requested.`);
    returnStateEvent(event, roomId, "m.room.bot.options", "_" + userId);
}

function getMembershipCount(event: MessageEvent, roomId: string): void {
    const client = MatrixClientPeg.get();
    if (!client) {
        sendError(event, _t("widget|error_need_to_be_logged_in"));
        return;
    }
    const room = client.getRoom(roomId);
    if (!room) {
        sendError(event, _t("scalar|error_room_unknown"));
        return;
    }
    const count = room.getJoinedMemberCount();
    sendResponse(event, count);
}

function canSendEvent(event: MessageEvent, roomId: string): void {
    const evType = "" + event.data.event_type; // force stringify
    const isState = Boolean(event.data.is_state);
    const client = MatrixClientPeg.get();
    if (!client) {
        sendError(event, _t("widget|error_need_to_be_logged_in"));
        return;
    }
    const room = client.getRoom(roomId);
    if (!room) {
        sendError(event, _t("scalar|error_room_unknown"));
        return;
    }
    if (room.getMyMembership() !== KnownMembership.Join) {
        sendError(event, _t("scalar|error_membership"));
        return;
    }
    const me = client.credentials.userId!;

    let canSend: boolean;
    if (isState) {
        canSend = room.currentState.maySendStateEvent(evType, me);
    } else {
        canSend = room.currentState.maySendEvent(evType, me);
    }

    if (!canSend) {
        sendError(event, _t("scalar|error_permission"));
        return;
    }

    sendResponse(event, true);
}

function returnStateEvent(event: MessageEvent, roomId: string, eventType: string, stateKey: string): void {
    const client = MatrixClientPeg.get();
    if (!client) {
        sendError(event, _t("widget|error_need_to_be_logged_in"));
        return;
    }
    const room = client.getRoom(roomId);
    if (!room) {
        sendError(event, _t("scalar|error_room_unknown"));
        return;
    }
    const stateEvent = room.currentState.getStateEvents(eventType, stateKey);
    if (!stateEvent) {
        sendResponse(event, null);
        return;
    }
    sendResponse(event, stateEvent.getContent());
}

async function getOpenIdToken(event: MessageEvent): Promise<void> {
    try {
        const tokenObject = await MatrixClientPeg.safeGet().getOpenIdToken();
        sendResponse(event, tokenObject);
    } catch (ex) {
        logger.warn("Unable to fetch openId token.", ex);
        sendError(event, "Unable to fetch openId token.");
    }
}

async function sendEvent(
    event: MessageEvent<{
        type: keyof StateEvents;
        state_key?: string;
        content?: IContent;
    }>,
    roomId: string,
): Promise<void> {
    const eventType = event.data.type;
    const stateKey = event.data.state_key;
    const content = event.data.content;

    if (typeof eventType !== "string") {
        sendError(event, _t("scalar|failed_send_event"), new Error("Invalid 'type' in request"));
        return;
    }
    const allowedEventTypes = ["m.widgets", "im.vector.modular.widgets", "io.element.integrations.installations"];
    if (!allowedEventTypes.includes(eventType)) {
        sendError(event, _t("scalar|failed_send_event"), new Error("Disallowed 'type' in request"));
        return;
    }

    if (!content || typeof content !== "object") {
        sendError(event, _t("scalar|failed_send_event"), new Error("Invalid 'content' in request"));
        return;
    }

    const client = MatrixClientPeg.get();
    if (!client) {
        sendError(event, _t("widget|error_need_to_be_logged_in"));
        return;
    }

    const room = client.getRoom(roomId);
    if (!room) {
        sendError(event, _t("scalar|error_room_unknown"));
        return;
    }

    if (stateKey !== undefined) {
        // state event
        try {
            const res = await client.sendStateEvent(roomId, eventType, content, stateKey);
            sendResponse(event, {
                room_id: roomId,
                event_id: res.event_id,
            });
        } catch (e) {
            sendError(event, _t("scalar|failed_send_event"), e as Error);
            return;
        }
    } else {
        // message event
        sendError(event, _t("scalar|failed_send_event"), new Error("Sending message events is not implemented"));
        return;
    }
}

async function readEvents(
    event: MessageEvent<{
        type: string;
        state_key?: string | boolean;
        limit?: number;
    }>,
    roomId: string,
): Promise<void> {
    const eventType = event.data.type;
    const stateKey = event.data.state_key;
    const limit = event.data.limit;

    if (typeof eventType !== "string") {
        sendError(event, _t("scalar|failed_read_event"), new Error("Invalid 'type' in request"));
        return;
    }
    const allowedEventTypes = [
        "m.room.power_levels",
        "m.room.encryption",
        "m.room.member",
        "m.room.name",
        "m.widgets",
        "im.vector.modular.widgets",
        "io.element.integrations.installations",
    ];
    if (!allowedEventTypes.includes(eventType)) {
        sendError(event, _t("scalar|failed_read_event"), new Error("Disallowed 'type' in request"));
        return;
    }

    let effectiveLimit: number;
    if (limit !== undefined) {
        if (typeof limit !== "number" || limit < 0) {
            sendError(event, _t("scalar|failed_read_event"), new Error("Invalid 'limit' in request"));
            return;
        }
        effectiveLimit = Math.min(limit, Number.MAX_SAFE_INTEGER);
    } else {
        effectiveLimit = Number.MAX_SAFE_INTEGER;
    }

    const client = MatrixClientPeg.get();
    if (!client) {
        sendError(event, _t("widget|error_need_to_be_logged_in"));
        return;
    }

    const room = client.getRoom(roomId);
    if (!room) {
        sendError(event, _t("scalar|error_room_unknown"));
        return;
    }

    if (stateKey !== undefined) {
        // state events
        if (typeof stateKey !== "string" && stateKey !== true) {
            sendError(event, _t("scalar|failed_read_event"), new Error("Invalid 'state_key' in request"));
            return;
        }
        // When `true` is passed for state key, get events with any state key.
        const effectiveStateKey = stateKey === true ? undefined : stateKey;

        let events: MatrixEvent[] = [];
        events = events.concat(room.currentState.getStateEvents(eventType, effectiveStateKey!) || []);
        events = events.slice(0, effectiveLimit);

        sendResponse(event, {
            events: events.map((e) => e.getEffectiveEvent()),
        });
        return;
    } else {
        // message events
        sendError(event, _t("scalar|failed_read_event"), new Error("Reading message events is not implemented"));
        return;
    }
}

const onMessage = function (event: MessageEvent): void {
    if (!event.origin) {
        // @ts-ignore - stupid chrome
        event.origin = event.originalEvent.origin;
    }

    // Only the integration manager's own iframe may make requests. Checking its origin alone is not enough: any
    // other frame from the same origin, such as a widget or a frame nested in one, would also pass.
    const manager = openManager;
    // TODO -- Scalar postMessage API should be namespaced with event.data.api field
    // Fix following "if" statement to respond only to specific API messages.
    if (
        !manager ||
        event.source !== manager.window ||
        event.origin !== manager.origin ||
        !event.data?.action ||
        event.data.api // Ignore messages with specific API set
    ) {
        // don't log this - debugging APIs and browser add-ons like to spam
        // postMessage which floods the log otherwise
        return;
    }

    if (event.data.action === Action.CloseScalar) {
        dis.dispatch({ action: Action.CloseScalar });
        sendResponse(event, null);
        return;
    }

    const roomId = event.data.room_id;
    const userId = event.data.user_id;

    if (!roomId) {
        // These APIs don't require roomId
        if (event.data.action === Action.GetWidgets) {
            getWidgets(event, null);
            return;
        } else if (event.data.action === Action.SetWidget) {
            setWidget(event, null);
            return;
        } else if (event.data.action === Action.GetOpenIdToken) {
            void getOpenIdToken(event);
            return;
        } else {
            sendError(event, _t("scalar|error_missing_room_id_request"));
            return;
        }
    }

    // The integration manager may only act on the room it was opened for
    if (roomId !== manager.roomId) {
        sendError(event, _t("scalar|error_room_not_visible", { roomId: roomId }));
        return;
    }

    // Get and set room-based widgets
    if (event.data.action === Action.GetWidgets) {
        getWidgets(event, roomId);
        return;
    } else if (event.data.action === Action.SetWidget) {
        setWidget(event, roomId);
        return;
    }

    // These APIs don't require userId
    if (event.data.action === Action.JoinRulesState) {
        getJoinRules(event, roomId);
        return;
    } else if (event.data.action === Action.SetPlumbingState) {
        setPlumbingState(event, roomId, event.data.status);
        return;
    } else if (event.data.action === Action.GetMembershipCount) {
        getMembershipCount(event, roomId);
        return;
    } else if (event.data.action === Action.GetRoomEncryptionState) {
        void getRoomEncState(event, roomId);
        return;
    } else if (event.data.action === Action.CanSendEvent) {
        canSendEvent(event, roomId);
        return;
    } else if (event.data.action === Action.SendEvent) {
        void sendEvent(event, roomId);
        return;
    } else if (event.data.action === Action.ReadEvents) {
        void readEvents(event, roomId);
        return;
    }

    if (!userId) {
        sendError(event, _t("scalar|error_missing_user_id_request"));
        return;
    }
    switch (event.data.action) {
        case Action.MembershipState:
            getMembershipState(event, roomId, userId);
            break;
        case Action.invite:
            void inviteUser(event, roomId, userId);
            break;
        case Action.Kick:
            kickUser(event, roomId, userId);
            break;
        case Action.BotOptions:
            botOptions(event, roomId, userId);
            break;
        case Action.SetBotOptions:
            setBotOptions(event, roomId, userId);
            break;
        case Action.SetBotPower:
            void setBotPower(event, roomId, userId, event.data.level, event.data.ignoreIfGreater);
            break;
        default:
            logger.warn("Unhandled postMessage event with action '" + event.data.action + "'");
            break;
    }
};

/**
 * The integration manager iframe which may make requests, and what it was opened for.
 */
export interface IntegrationManagerFrame {
    /**
     * The window of the integration manager's iframe.
     */
    window: Window;
    /**
     * The origin of the URL the integration manager was loaded from.
     */
    origin: string;
    /**
     * The room the integration manager was opened for.
     */
    roomId: string;
}

let openManager: IntegrationManagerFrame | undefined;

/**
 * Starts handling requests from an integration manager's iframe, in place of any other.
 */
export function startListening(manager: IntegrationManagerFrame): void {
    if (!openManager) {
        window.addEventListener("message", onMessage, false);
    }
    openManager = manager;
}

/**
 * Stops handling requests from an integration manager's iframe. Does nothing if another took its place since.
 */
export function stopListening(managerWindow: Window): void {
    if (openManager?.window !== managerWindow) return;
    window.removeEventListener("message", onMessage, false);
    openManager = undefined;
}
