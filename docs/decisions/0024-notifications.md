# 0024. Notify about the conversations, with standard web push

- Status: Accepted
- Date: 2026-12-28
- [0041](0041-notifications-of-the-app.md) adds the native app to it, and what a silenced channel still tells

## Context

He only sees an answer of the assistant (0023) if he opens Lifeboard. An approval
can wait for him without him knowing, and so can a reminder.

An iPhone gives notifications to a web application only when it was added to the
Home Screen, and only after a tap. They go through a service of who makes the
browser, which calls the device. If a push arrives and shows nothing, the iPhone
cancels the subscription.

During a turn the assistant writes many messages, and each one looks finished. One
notification for each would be noise.

## Decision

- Lifeboard sends standard web push: RFC 8291 to encrypt and RFC 8292 to sign. Both
  are written here with Ruby's OpenSSL, and tested with the official example. They
  are about a hundred lines, less to follow than one more dependency.
- **The server decides when to notify**, and every push shows a notification:
  - a question, even in the middle of a turn. One without buttons is sent as text, and
    the plugin says that the assistant is waiting for him;
  - the end of a turn, with its last message;
  - a message in a channel where the assistant isn't working, such as a reminder.
- A message can be quiet: it is in the conversation, but never notifies or takes the place
  of the answer. The plugin asks for it in what the assistant says about its own skills and
  memory after an answer. It recognizes them by the text that Hermes has for them, because
  they have no mark of their own.
- Each channel keeps `settled_message_id`: the last message that he saw to the end or
  was told about. Nothing up to it is told again. That one number avoids repeated
  notifications, old ones after a restart, and old ones on the first subscription.
- The server waits 4 seconds before it decides. An open conversation says which was the
  last message that ended on its screen, and that one isn't told. `read_at` isn't
  enough, because a message counts as read from its first words, and he may leave
  before the end.
- Sending is a job for each device, so a slow service never delays the assistant. A
  device that is gone (404 or 410) is removed. Other failures are tried 4 times, in
  about two minutes.
- The server calls the address that a device gives, so only the services of Apple,
  Google and Mozilla are accepted, over HTTPS.
- The key pair of the server, and the addresses and keys of the devices, are encrypted
  in the database (0006). None of them is written to the log, nor is the text of
  messages.
- Notifications are turned on in each device. Whether a channel notifies is one choice
  for all of them, and every channel starts on. These settings are read from the server
  and aren't part of the copy on the device (0011).
- A device confirms its subscription every time Lifeboard opens, because the browser can
  replace or drop it. Erasing the data of a device also turns its notifications off.

| Table | Fields | Example |
| --- | --- | --- |
| `push_keys` | `pem` | one row, encrypted |
| `push_subscriptions` | `endpoint_digest`, `endpoint`, `p256dh`, `auth` | one row for each device, all encrypted but the digest |
| `channels` | `notifies`, `settled_message_id` | `true`, `412` |
| `messages` | `quiet` | `false` |

Rejected:

- **A gem for web push.** It would bring its own dependencies for a small part that
  doesn't change.
- **A service such as Pushover or ntfy.** Another account, the text would be readable by
  it, and a tap wouldn't open the conversation in Lifeboard.
- **Deciding in the device whether to show.** An iPhone cancels the subscription.
- **Notifying each message.** Noise during a turn.
- **Sending a question without the 4 seconds.** He would also be notified about the ones
  that are on his screen.

## Consequences

- A notification takes from 4 to about 7 seconds to leave the server.
- The services of Apple, Google and Mozilla know when a notification is sent and to
  which device, but can't read it. The beginning of the message shows on the locked
  screen, unless the iPhone is set to hide it.
- A conversation left visible on a computer counts as seen, and the iPhone isn't
  notified.
- A reminder that arrives in the middle of a turn is only told with the end of it, and
  the notification has the last message.
- If Hermes changes how it writes about its own skills, those messages notify again. The
  test of the plugin compares them with the version installed.
- If a notification is lost, the message is still in the conversation, marked as unread.
- If the root key is lost, the key pair and the devices can't be read. Empty
  `push_keys` and `push_subscriptions`, and turn notifications on again in each device.
