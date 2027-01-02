# 0041. Notify in the native app, without Apple reading it

- Status: Accepted
- Date: 2027-01-02

## Context

The native app (0040) can't get the notifications of the browser (0024). Apple takes its own, with a key that it
gives to the developer, and only over HTTP/2. Unlike web push, it can read what it carries.

Until now every notification was the same. What he waits for and what arrives by itself, such as a summary of a
scheduled task, made the same sound, and silencing a channel also silenced the answers to him.

## Decision

What he approved:

- **An answer to him, the assistant waiting for him, and a reminder always have sound.** Messages of progress
  never notify.
- **What arrives by itself follows its channel**: `sound`, `silent` or `none`.
- A reminder breaks through Focus in the devices where he allows it. Nothing else does.
- He can answer in the notification, after Face ID. **A request for permission never has buttons there**, and only
  opens the conversation.
- On a locked phone it says what kind it is and, when the system lets the app say it, the channel. Nothing that he
  or the assistant wrote shows.

Technical choices of ours:

- **The server decides the kind of each message**, in this order: `permission`, `asking`, `reminder`, `answer` and
  `news`. The assistant says which message is a reminder and which asks for permission, because the text doesn't.
- **It is an answer when he wrote something that no turn has answered yet.** Each channel keeps
  `answered_message_id`, the last message that ended a turn. `settled_message_id` (0024) isn't enough: a question in
  the middle of the turn, or its first words on his screen, move it. The answer would then be news, and wouldn't be
  told in a channel with `none`.
- **A reminder is told by itself**, even while the assistant works there. It doesn't settle the channel, or the answer
  before it would never be told.
- **Apple and the locked phone only get the words of the kind.** The rest is sealed with AES-256-GCM, with a secret that
  each device makes and sends over the private network. The app opens it in the phone, before it is shown.
- **`curl` sends it**, because Ruby doesn't speak HTTP/2. Everything goes through its input: other programs can see
  the arguments of a command. The signature of 0024 is the same one, and it is made again after 40 minutes, because
  Apple refuses both an old one and a new one each time.
- The key of Apple, and the token and the secret of each device, are encrypted in the database (0006), and never in
  the log. A task saves the key from the file that Apple gives.
- A device that Apple doesn't know anymore is removed. Other failures are tried again as in 0024. Without a key
  nothing is sent to the app, and nothing fails.
- **Web push stays**, for the devices that have it. It has no silent notifications, so there `silent` is the same as
  `sound`.

| Table | Fields | Example |
| --- | --- | --- |
| `apple_keys` | `pem`, `key_id`, `team_id` | one row, all encrypted |
| `app_devices` | `token_digest`, `token`, `secret`, `environment`, `breaks_focus` | one row for each device, with token and secret encrypted |
| `channels` | `alert`, `answered_message_id` | `silent`, `412`. `notifies` stays for the web version, and is false only with `none` |
| `messages` | `reminder`, `permission`, `asking` | `true`. The last one is a question that he answers by writing |

Rejected:

- **A gem for HTTP/2.** It would bring its own dependencies, for one request that `curl` already knows how to make.
- **Sending the text to Apple as it is.** It is the usual way, and simpler. But these messages can have anything of
  his life, and today nobody in the middle can read them.
- **Only a notification without text, with the app asking the server for it.** The phone isn't always on the private
  network, and then it would never say more than that there is something.
- **A button to allow a command in the notification.** There is no place there for the whole command, and a tap by
  habit could run something that he didn't read.
- **Letting the app decide what has sound.** Apple shows the notification even when the app fails to change it, and the
  rules would be in two places.

## Consequences

- Apple knows when something is sent, to which device, its kind and the number of the channel. Not its name or text.
- **If the app can't open what it got, the words of the kind show**, and a tap still opens Lifeboard. That happens with a
  secret that changed, or when the system stops the app.
- **Silencing a channel isn't complete silence anymore**, also on the web: what answers him, asks or reminds still
  arrives there.
- A later message about something that he asked before, when the turn has already ended, is news.
- A plugin from before this version doesn't say what asks for permission, and it would arrive with buttons. Update the
  plugin before saving the key.
- Choices so long that they don't fit in a notification are left out of it. They are in the conversation.
- When a connection ends before Apple's answer, trying again can notify twice.
- If `curl` is missing or can't speak HTTP/2, only the app isn't notified, and the log says so.
- If the root key is lost, empty `apple_keys` and `app_devices`, save the key again and open the app in each device. If
  the key of Apple leaks, somebody could only send notifications to devices whose token they also have. Revoke it in the
  account and save another one.
