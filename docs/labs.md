# Labs features

If Labs is enabled in the [Element config](config.md), you can enable some of these features by going
to `Settings->Labs`. This list is non-exhaustive and subject to change, chat in
[#element-web:matrix.org](https://matrix.to/#/#element-web:matrix.org) for more information.

If a labs features gets more stable, it _may_ be promoted to a beta feature
(see [Betas](./betas.md)).

**Be warned! Labs features are not finalised, they may be fragile, they may change, they may be
dropped. Ask in the room if you are unclear about any details here.**

## Render LaTeX maths in messages (`feature_latex_maths`)

Enables rendering of LaTeX maths in messages using [KaTeX](https://katex.org/). LaTeX between single dollar-signs is interpreted as inline maths and double dollar-signs as display maths (i.e. centred on its own line).

## Message pinning (`feature_pinning`)

Allows you to pin messages in the room. To pin a message, use the 3 dots to the right of the message
and select "Pin".

## Jump to date (`feature_jump_to_date`)

Note: This labs feature is only visible when your homeserver has MSC3030 enabled
(in Synapse, add `experimental_features` -> `msc3030_enabled` to your
`homeserver.yaml`) which means `GET /_matrix/client/versions` responds with
`org.matrix.msc3030` under the `unstable_features` key.

Adds a dropdown menu to the date separator headers in the timeline which allows
you to jump to last week, last month, the beginning of the room, or choose a
date from the calendar.

Also adds the `/jumptodate 2022-01-31` slash command.

## New ways to ignore people (`feature_mjolnir`)

When enabled, a new settings tab appears for users to be able to manage their ban lists.
This is a different kind of ignoring where the ignored user's messages still get rendered,
but are hidden by default.

Ban lists are rooms within Matrix, proposed as [MSC2313](https://github.com/matrix-org/matrix-doc/pull/2313).
[Mjolnir](https://github.com/matrix-org/mjolnir) is a set of moderation tools which support
ban lists.

## Verifications in DMs (`feature_dm_verification`)

An implementation of [MSC2241](https://github.com/matrix-org/matrix-doc/pull/2241). When enabled, verification might not work with devices which don't support MSC2241.

This also includes a new implementation of the user & member info panel, designed to share more code between showing community members & room members. Built on top of this new panel is also a new UX for verification from the member panel.

The setting will be removed in a future release, enabling it non-optionally for
all users.

## Bridge info tab (`feature_bridge_state`)

Adds a "Bridge Info" tab to the Room Settings dialog, if a compatible bridge is
present in the room. The Bridge info tab pulls information from the `m.bridge` state event ([MSC2346](https://github.com/matrix-org/matrix-doc/pull/2346)). Since the feature is based upon a MSC, most
bridges are not expected to be compatible, and users should not rely on this
tab as the single source of truth just yet.

## Live location sharing (`feature_location_share_live`) [In Development]

Enables sharing your current location to the timeline, with live updates.

## Video rooms (`feature_video_rooms`) [Beta]

Enables support for creating video rooms, which are persistent video chats that users can jump in and out of.

## Element Call video rooms (`feature_element_call_video_rooms`) [In Development]

Enables support for video rooms that use Element Call rather than Jitsi, and causes the 'New video room' option to create Element Call video rooms rather than Jitsi ones.

This flag will not have any effect unless `feature_video_rooms` is also enabled.

## MatrixRTC call slots (`feature_matrixrtc_slots`) [In Development]

Only allows starting or joining Element Call calls with a valid slot state event in the room.

## Enable the notifications panel in the room header (`feature_notifications`)

Unreliable in encrypted rooms.

## Knock rooms (`feature_ask_to_join`) [In Development]

Enables knock feature for rooms. This allows users to ask to join a room.

## Exclude insecure devices when sending/receiving messages (`feature_exclude_insecure_devices`)

Do not send or receive messages to/from devices that are not properly verified. Users with unverified devices will not
receive your messages at all on those devices, and if they send messages, you will not be able to read them, but you
will be aware that a message exists.

## New notifications settings (`feature_notification_settings2`) [Beta]

Replaces the legacy notification settings with a new one to manage push rules.

## User status (`feature_user_status`)

Enables setting a status message in your profile and to be able to view other's statuses.
Requires [MSC4429](https://github.com/matrix-org/matrix-spec-proposals/pull/4429) and [MSC4426](https://github.com/matrix-org/matrix-spec-proposals/pull/4426).

**Warning** This feature has options which are not backwards compatible, disabling
it may have unintended consequences.

## Log in with QR (`feature_login_with_qr`)

Enables logging in to Element Web/Desktop by using Element X to scan a QR code.
Requires server support, based on the v2024 edition of [MSC4108](https://github.com/matrix-org/matrix-spec-proposals/pull/4108).
Can only be configured via config.json, as labs flags cannot be set until after login, and are cleared on log out. The UI option is disabled.
Note, this does not affect the existing `Link new device` flow using the same MSC.

## Element Call React Component (`feature_element_call_react`)

Renders Element Call as a React component instead of a widget.

## Element Call Document Picture-in-Picture (`feature_element_call_document_pip`)

Offers a room header button to move an ongoing call into a floating window that stays on top of other windows.
In a browser this uses the
[Document Picture-in-Picture API](https://developer.mozilla.org/en-US/docs/Web/API/Document_Picture-in-Picture_API);
the flag is greyed out and kept off in browsers without it. Element Desktop opens a window of its own instead.
Only has an effect together with `feature_element_call_react`; otherwise Element Web's own in-app
Picture-in-Picture is used.

## Remove location and other metadata from uploads (`feature_strip_upload_metadata`)

Removes metadata which could identify the sender from images, video and audio before they are uploaded. The media
itself is not re-encoded, so its quality is unchanged, and the parts needed to display it correctly are kept:
orientation, colour space, etc.

The upload dialog shows a "Remove location and other metadata" option, ticked by default, for files whose
format is supported. Untick it to send a file exactly as it is. If the metadata can't be removed from a file
then it is not uploaded. Profile, room and space avatars are always stripped while the feature is enabled.

Supported formats:

- JPEG, including Ultra HDR photos with gain maps
- PNG/APNG
- WebP
- GIF
- JPEG XL
- BMP
- TIFF
- HEIC, HEIF and AVIF
- SVG, including images embedded in them
- MP4, QuickTime (MOV), M4V and 3GP video
- M4A, MP3, FLAC and WAV audio

Other files are uploaded unchanged.

## Send several images and videos as one gallery (`feature_send_galleries`)

Lets you send several images and videos as one gallery message, as proposed in
[MSC4274](https://github.com/matrix-org/matrix-spec-proposals/pull/4274), using its unstable `dm.filament.gallery`
msgtype like Element X.

When you attach two or more images or videos, the upload dialog offers "Send as one gallery". It opens a preview of
the items, where you can remove any you don't want and add a caption. Other files are still sent as separate
messages. A gallery holds at most 60 items, and larger selections are split into several galleries.

Clients that don't support galleries yet, such as older versions of Element, many other clients and bridges, show
nothing or only the caption, so the option is off by default.
