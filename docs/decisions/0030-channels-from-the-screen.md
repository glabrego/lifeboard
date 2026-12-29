# 0030. Manage the channels, and capture tasks and events, from the screen

- Status: Accepted
- Date: 2026-12-28

## Context

Channels (0023) were created and renamed with a command on the machine, and couldn't be deleted.
The rules of each one for the assistant were in the settings of the plugin, where only a
restart changes them.

Scheduled jobs and scripts send messages to a channel by its key, from outside Lifeboard. They
don't know when he changes something on the screen.

He also wants to write down a task or an event from any screen, without choosing a conversation
or explaining what to do with it.

## Decision

What he approved:

- **He creates, renames and deletes channels.** A channel can have instructions for the
  assistant.
- **What an automation sends to a deleted channel arrives in the main one.** The main channel is
  the first one, and can't be deleted.
- **A capture becomes a task or an event.** It is a message in the channel `notas`, or in the
  main one, and the answer there says what was created.

Technical choices of ours:

- All of it is only for the owner and only online, under the rules of 0017.
- **The key of a channel comes from its name and never changes**, because automations are pointed
  at it. It is never used again either: the row of a deleted channel stays forever, with only its
  key, so an old automation doesn't end up in a new channel with the same name.
- The device makes a key for each channel that it creates, so that trying again doesn't create two.
  It is kept in `settings`, as `channel` and that key.
- **Deleting a channel deletes its messages and files at once**, and the devices are told of each
  one. If the assistant is working there, it is asked to stop. If it isn't, it isn't asked,
  because its answer to that would arrive in the main channel.
- **The assistant is asked to forget** the history that it has of a deleted conversation, in every
  request for news until it confirms. Only a new one ends the wait of a request. An older plugin
  never confirms, and would otherwise ask again without a pause.
- What the assistant still does in a deleted channel shows as work in the main one, and its end
  never ends the work that the main one has of its own.
- Instructions go with each message, so a change is worth from the next one on. They are added
  to the ones in the settings of the plugin.
- **`messages.intent` says that a message is a capture.** Lifeboard doesn't create the task or the
  event, and only tells the assistant what he wants. It knows the projects, the dates and how
  he writes them.
- **A capture waits until its channel is free.** A new message interrupts what the assistant is
  doing, and he doesn't see that when he captures from another screen. They go one at a time, after
  the other messages of the channel. The next one waits up to 3 seconds more, because the
  assistant takes a moment to say that it has started.

| Field | Example |
| --- | --- |
| `channels.instructions` | `Save the recipes that I send here`, up to 4,000 characters, null without any |
| `channels.deleted_at` | when he deleted it, null in the others |
| `channels.forgotten_at` | when the assistant confirmed that it has forgotten |
| `messages.intent` | `task` or `event`, null in what isn't a capture |

Rejected:

- **Deleting the row too.** An automation would get an error, and what it sends would be lost.
- **An address for each automation.** The ones that exist would have to change, and he would
  have to manage them.
- **Archiving a channel.** It is one more state to explain, and he asked for what goes away.
- **A form for the task, with project and date.** Longer to fill than a sentence, and a voice has
  no fields.
- **Creating the task from Rails.** It would have to understand the sentence, and to write new lines
  in the vault, which it only does to complete a task (0019).

## Consequences

- **Deleting can't be undone.** The last backup (0021) has the messages, but not the files, and going
  back to it takes everything else back too.
- What became a note, a task or a memory stays, and so do the daily backups.
- What an automation sends to a deleted channel mixes with the main one until he changes it.
  Nothing says from which channel it came.
- If he deletes the channel `notas`, captures go to the main one, also after he creates another
  with the same name, because its key is `notas-2`.
- While the assistant is off, or busy in that channel, a capture waits and nothing is created. If it
  stops in the middle of one, that capture isn't tried again, and he sees it without an answer.
- An older plugin takes a capture for an ordinary message, without the intent.
- If the assistant never confirms that it has forgotten, its history stays in it, and the request
  is repeated. Lifeboard doesn't show that.
- An answer that was being written when he deleted the channel is lost with it.
- Deleting thousands of messages takes about a second for each five thousand, and nothing else can
  be written meanwhile.
