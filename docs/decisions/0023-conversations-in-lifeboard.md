# 0023. Keep the conversations in Lifeboard, as a platform of the assistant

- Status: Accepted
- Date: 2026-12-28
- Supersedes: [0009](0009-chat-with-the-assistant.md)

## Context

0009 planned a chat in which Rails calls the HTTP API of the assistant, and the
assistant keeps the history. That API has no channels, takes only images, and
can't receive the messages that the assistant sends by itself, such as reminders.
Messaging apps are connected to the assistant in another way: a plugin receives
the messages and delivers the answers. Rules for each channel, schedules, approvals
and voice already work through it.

Whoever writes to the assistant can make it run commands on the machine that runs
Lifeboard, so who can write matters more here than in the rest of the application.

## Decision

Lifeboard is one more messaging platform of the assistant, and keeps the
conversations.

- `channels`, `messages`, `questions` and `question_options` are stored in
  Lifeboard and copied to the devices like everything else (0011). They can be read
  offline and searched (0018).
- The plugin is in [`integrations/hermes`](../../integrations/hermes). It asks
  Lifeboard for news and writes the answers. Lifeboard never calls the assistant,
  so 0009 isn't an exception to 0004 anymore.
- The plugin has its own key, of which Lifeboard keeps only the digest. It opens
  nothing but the conversations, a new one replaces it, and it is refused in
  requests that came through Tailscale.
- Only the owner writes, answers and stops, under the rules of 0017. The assistant
  can't write in his name or change what he wrote.
- A message is given to the plugin until it confirms that it arrived. Each one has a
  key made by the device, so that trying again doesn't send it twice.
- A command, such as `/restart`, is confirmed before it runs. Confirmed after, it
  could come again when the assistant is back, and restart it again. In exchange, a
  command can be lost if the assistant stops at that moment, and he sends it again.
- Requests for news are held until there are some: up to 10 seconds for a device
  with a conversation open, and 20 for the plugin. An answer is shown while it is
  written, without another kind of connection.
- An approval or a question with choices shows buttons, and waits for a tap. The
  first answer counts, and the assistant checks again who may give it.
- Messages are shown as text with a small part of Markdown, by the same code as the
  notes. HTML in them is never interpreted.
- Offline, what he writes stays on the device as a draft, and he sends it later.
- Conversas takes the place of Aparelho among the tabs. Aparelho is now an icon at
  the top.

Files, voice and notifications come later, each with its own decision.

## Consequences

- Without the assistant, the conversations can still be read, and a message waits
  until it is back.
- Lifeboard now has data that isn't anywhere else. The daily backup (0021) includes
  it, but what was said after the last one can be lost.
- A flaw in Lifeboard is more serious, because it could reach the assistant and its
  tools.
- Other programs of the same user on the machine could write as the owner, by making
  up the header of Tailscale. They can already read the same files.
- An open conversation holds a thread of the server, so there are more of them, and a
  restart ends these requests after 3 seconds.
- The plugin depends on the assistant's programming interface, which can change in an
  update. `integrations/hermes/test_adapter.py` checks it with the version installed.
