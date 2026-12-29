# 0029. Temporary conversations, answered by an assistant that can't change anything

- Status: Accepted
- Date: 2026-12-28

## Context

Every conversation (0023) is a channel about a subject. A quick question, such as how to
water a plant, has no channel, and in any of them it stays in the way of what matters.

The assistant also treats everything as something to act on. In a channel it can write in the
vault, keep something in its memory or run a command. For a question that shouldn't leave a
trace, nothing of that is wanted, and he may paste there a text that someone else wrote.

## Decision

What he approved:

- **A few questions, without side effects, gone 7 days after the last message**, whoever wrote
  it. In the list they never mix with the channels.
- He starts one from the list or from the button that captures, and can rename and delete it.

Technical choices of ours:

- **Another profile of Hermes answers, called `temporary`. It can search the web and look at
  what he sends, and has no vault, calendar, terminal, files, memory, skills or messages to
  others.** What it doesn't have it can't use, whatever is written in the conversation.
  The plugin chooses the profile by the `kind` that comes with each message. If the profile is
  missing nobody answers, and he sees that it isn't set up.
- **Lifeboard only gives these messages to a plugin that says that it knows what they are.** An
  older one, still running after an update, would have them answered with every power. They wait
  for the new one.
- A temporary conversation is a row of `channels` with another `kind`, so messages, files,
  voice, notifications and the copy on the devices are the ones that already exist.
- It is created together with its first message, in one request, so there is never an empty one.
  The key of that message is what makes trying again safe.
- Its name is a summary of its subject, that the assistant writes in the background right after
  the first message, with the model of the profile and without what is covered between `||`. The
  subject of a photo or a document is taken from the answer too. A greeting has no subject yet, so
  the next message is tried. Until then, or if it fails, the name is the beginning of the first
  message, and `Áudio` for a voice without its transcript. It is named once, and a name that he
  gave stays.
- **An hourly job deletes them**, because the machine can be asleep at any fixed time. It never
  deletes one in which the assistant is working. Opening or renaming one doesn't make it last
  longer.
- **Deleting is for real.** The messages and the files go away at once. The row stays without
  its name until the assistant says that it has forgotten the conversation too, and is then
  deleted. How it is told is in [0030](0030-channels-from-the-screen.md).
- What the assistant still sends there after that is refused with 404 and dropped. There is
  nobody waiting for it, and in another conversation it would make no sense.

| Field of `channels` | Example |
| --- | --- |
| `kind` | `temporary`, or `channel` |
| `key` | `temporary-3f9a0c71d2be`, always random |
| `deleted_at`, `forgotten_at` | the second is only used in channels |

Rejected:

- **Only asking for it in the prompt.** The tools would still be there. A model can forget a
  request, or be convinced by a text that he pasted, and a mistake would reach the vault.
- **Hiding the conversation instead of deleting it.** It would look gone, and still be in the
  database, in every new backup and in the history of the assistant.
- **A new table.** Messages, files, questions, notifications and the devices would all need to
  know two kinds of parent, for a difference of one field.
- **Keeping them only on the device.** The assistant answers through the server, and he goes on
  with a conversation in another device.

## Consequences

- **After deleting, some of it remains:**
  - the daily backups of Lifeboard (0021), which are encrypted, have the messages of the days
    when they existed. The files were never in them;
  - what already became a note, a task or a memory, in the case of a channel. A temporary
    conversation can't make any of these;
  - the history of the assistant, until it is running and confirms that it has forgotten;
  - what services outside received to answer: the model, the web search, the speech;
  - the space that it had in the file of the database, until something else is written there.
- A device that is offline still shows it until it connects again. A notification that was
  already sent stays, and opens an address that doesn't exist anymore.
- If he wants to keep something, he has to take it to a channel before the 7 days.
- If the assistant is off for 7 days, a question that it never saw is deleted too.
- **The barrier is as good as the profile.** Lifeboard only says which kind a message is, and
  can't check what the profile can do. A tool added to it by mistake is available.
- A plugin from before this version ignores the kind, and would answer with everything it can do.
  The plugin has to be updated together with Lifeboard.
- If the job doesn't run, the conversations stay longer, and nothing is lost. If deleting fails in
  the middle nothing is deleted, and it is tried again an hour later. A file that is left on the
  disk is deleted by the job of 0026 after a day.
