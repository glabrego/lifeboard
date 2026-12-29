# 0032. Capture from any screen, and let the assistant make the task or the event

- Status: Accepted
- Date: 2026-12-28

## Context

Something to remember comes at any moment, often away from a keyboard. Until now he had to
find the right conversation first, and only then write or speak.

What he captures can be a question, something for a channel, a task or an event. A task is
a line in a note of the vault, with a project and maybe a date (0016). An event is in his
calendar, which Lifeboard only reads (0020). Both start as a sentence, such as "water the
plants on Friday", or as a voice or a photo.

## Decision

What he approved:

- **A sheet opens over any screen**, with a field, photos, files and a recording that he can
  hear before sending. It asks where it goes: a new temporary conversation, a channel, a
  task or an event. It always starts at the new conversation, and remembers the last channel.
- **He stays where he was**, except in a new conversation, which opens. A short notice says
  what the assistant answered, and leads to it.

Technical choices of ours:

- **The assistant interprets tasks and events. There is no form.** `POST captures` takes the
  same text, voice or files as a message, and one word more, `intent`: `task` or `event`.
- **They are messages in a channel**, the one with the key `notas` or else the main one. So
  what he said, what was made of it and any question about it stay together, can be searched,
  read offline and corrected with one more sentence.
- The notice finds the answer in the copy on the device: the last finished message of the
  assistant after his, when the channel isn't working. What was said before the assistant
  took his message is about another one. The first line is the title. If it isn't in bold, as
  agreed with the plugin, the notice doesn't show the mark of something that was made.
- While it waits, the device asks for news as an open conversation does (0023), which holds a
  request in the server. It stops with the answer, or after 2 minutes. Then the notice says
  that the assistant is still working, and the answer comes with the update of every minute.
- What he wrote is a draft like the ones of the channels, with a place of its own. It stays
  when the sheet closes, when a request fails and when Lifeboard is closed. A recording is
  only in memory, as in a conversation (0028).
- **Without a connection he can write, and nothing is sent.** The button says so. It isn't
  kept to be sent later by itself, for the reasons of 0017: "tomorrow" would be another day,
  and he would think that the task exists.

### Trying again

The server knows a message by its key, wherever it is. The same key sent to another address
answers with the message that it already has. That is right for a second try, and wrong when
he changed the place or the words: nothing new would be sent, and he would see a success.

A new key isn't always safe either. When the answer of the first try was lost, the message
may have arrived, and there would be two.

- The device keeps what it tried last, also after closing: the key, the place, the text and
  the files.
- The same thing again uses the same key.
- Something else first updates the copy and looks for the earlier message in it. If it isn't
  there, this one goes with a new key. If it is, nothing is sent: the sheet says where it is
  and keeps the text, and he decides if he wants another one.
- A request that the server refused changed nothing, so it isn't remembered.

Rejected:

- **A form with a title, a project and a date.** It is slower than a sentence, can't be filled
  by voice, and Lifeboard would have to write new tasks to the vault and events to the
  calendar. The assistant already does both, with the rules he uses.
- **Creating the task without a channel.** An answer or a question would have no place, and a
  wrong date nothing to be corrected in.
- **A line of captures to send later.** See above.
- **Asking the server if a key is known.** One more address for something rare, that the copy
  already answers.
- **A notice made by the server.** It would repeat a message that the device receives anyway.

## Consequences

- Without the assistant a task isn't created. It waits in the channel until the assistant is
  back, and the notice only says that it is still working on it.
- The assistant can understand something wrong. He sees what was made, and corrects it there.
- The notices are only in memory. After closing Lifeboard, the answer is in the channel.
- An answer without words that explain it, or a reminder that comes to the same channel
  between his message and the answer, can appear in the notice in its place.
- If a request arrives at the server after the device gave up and looked for it, there can be
  two messages. Nothing is lost.
- Files of a try that had arrived are in that message. To send them somewhere else he has to
  choose them again.
- The security policy of the page now lets it play sounds made on the device, for the
  recording that wasn't sent.
