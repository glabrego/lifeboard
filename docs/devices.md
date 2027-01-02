# What the devices and the server agree on

The native app is in [another repository](decisions/0040-app-in-its-own-repository.md), and a version of it stays on
the phone until another one is installed. This is what an installed app counts on, and where the reasons are.
`test/integration/devices_test.rb` fails when one of these fields goes away.

## The rules

- **The server goes first.** A new field, collection or address can appear at any time, and an app that doesn't know it
  leaves it out.
- Nothing here is taken away, renamed or given another meaning while an installed app reads it. When there is no other
  way, `ChangeFeed::SCHEMA` goes up: an app that expects another number stops updating and says that it is old. So
  install the new app right after.
- **A new value in a field with fixed ones**, such as a `state` or a `kind`, is shown as the plainest one that the app
  knows: a message that is done, a file, a channel. Before version 11 of the app it hid the whole record. What the value
  means is lost until the app learns it, so when that matters the app goes first.

## Reading

`GET /api/v1/changes?epoch=…&since=…` gives what changed after a point, and everything without them
([0011](decisions/0011-data-on-the-device.md)). With `wait=<seconds>` it answers when there is news.

| Field | What the app does with it |
| --- | --- |
| `schema` | Has to be 13 |
| `epoch`, `cursor` | Go back in the next request |
| `reset` | The copy starts over |
| `more` | There is another part, to be asked for at once |
| `collections` | For each one, `saved` (whole records, with `id`) and `deleted` (only the ids) |
| `assistant.online`, `source.vault` | Whether the assistant is there, and the name for links to Obsidian |

The collections that the app reads today. It keeps the others without looking at them. Times are ISO 8601, with their offset.

| Collection | Fields |
| --- | --- |
| `channels` | `id`, `name`, `position`, `read_at`, `working`, `doing`, `kind`, `instructions`, `main` |
| `messages` | `id`, `channel_id`, `author`, `text`, `state`, `speech`, `intent`, `sent_at`, `questions`, `attachments` |
| its `questions` | `id`, `open`, `text`, `outcome`, `result`, `options` (`id`, `label`, `style`, `chosen`) |
| its `attachments` | `id`, `kind`, `name`, `type`, `bytes`, `digest`, `width`, `height`, `seconds`, `wave`, `transcript`, `original` |
| `entries` | `id`, `day_id`, `position`, `time`, `text`, `tags`, `cards` and the numbers read from the text ([0014](decisions/0014-log-entries-and-cards.md)) |
| its `cards` | `kind`, `title`, `subtitle`, `url`, `note`, `collapsed`, `images`, and in a review `about` and `rating` ([0042](decisions/0042-reviews-and-photos-as-taken.md)) |
| `commands` | `id`, `name`, `kind`, `description`, `hint`, `aliases` |
| `jobs` | `id`, `channel_id`, `title`, `started_at`, `ended_at`, `note`, `problem`, `helpers` ([0039](decisions/0039-work-in-progress.md)) |
| its `helpers` | `id`, `name`, `state`, `now`, `now_at`, `after`, `started_at`, `steps` (`name`, `minutes`, `done_at`), `shots` |

Files: `GET /api/v1/images/<digest>.webp` is the small copy of a picture, and `GET /api/v1/attachments/<id>/original`
the file as it was sent.

## Changing

Every request that changes something needs the header `X-Lifeboard`, and the login that Tailscale adds
([0017](decisions/0017-changes-only-by-the-owner.md)). A refusal is `{ "error": "<code>" }`.

| Request | What it does |
| --- | --- |
| `POST /api/v1/channels/<id>/messages` | Sends `text`, `key` and `attachments` (keys). The same `key` again is the same message |
| `POST /api/v1/channels` | With `kind` `temporary`, a conversation with its first `message`. With `channel`, a channel with `key`, `name` and `instructions` |
| `PATCH`, `DELETE /api/v1/channels/<id>` | Changes `name` or `instructions`, or deletes it |
| `PUT /api/v1/channels/<id>/reading` | He read it, and saw `message_id` to the end |
| `POST /api/v1/channels/<id>/stop` | Asks the assistant to stop |
| `PUT /api/v1/attachments/<key>` | The body is the file. `X-File-Name`, percent-encoded, and for a voice `X-Voice-Seconds` and `X-Voice-Wave` |
| `DELETE /api/v1/attachments/<key>` | He took it out before sending |
| `POST /api/v1/messages/<id>/speech` | Asks for the spoken version |
| `POST /api/v1/questions/<id>/answer` | He tapped `option_id` |
| `GET /api/v1/notifications` | In the first connection, to know that this is Lifeboard and that he may change things. Later, the choices below |
| `PUT /api/v1/app_device` | This device gets notifications: `token`, `environment`, `secret`, `breaks_focus` |
| `DELETE /api/v1/app_device` | It doesn't anymore: `token`. Also fine when there is none |
| `PATCH /api/v1/channels/<id>` | With `alert`, how the channel tells what arrives by itself |

The app reads `id` in the answer to a new message or conversation, and the whole attachment in the answer to a file.
`GET` of an original file and of the notifications also needs the login.

## Notifications

They come from Apple, and not from the feed ([0041](decisions/0041-notifications-of-the-app.md)).

- `token` is the one that Apple gave to the app, in hexadecimal, and `environment` is `sandbox` or `production`. `secret`
  is 32 random bytes made by the device, in base64. `breaks_focus` says whether a reminder can break through Focus there.
  The same token again replaces the rest. What can't be used is 422 `invalid`.
- `GET /api/v1/notifications` has `app`, which says whether the server has the key of Apple, and `channels` with `id`,
  `name` and `alert`. Temporary conversations aren't there.
- `alert` is `sound`, `silent` or `none`. Anything else is 422 `invalid`, and nothing of that request changes.

Codes: `too_large`, `no_space`, `invalid`, `sent`, `closed`, `main_channel`, `forbidden` and `missing_attachment`. With the
last one, the app sends the files again. It also acts on the status alone: 403, 404, 422 for a spoken version, and 502
to 504 as a server that can't be reached.
