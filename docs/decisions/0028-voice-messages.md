# 0028. Voice messages, and answers that can be heard

- Status: Accepted
- Date: 2026-12-28

## Context

He wants to talk to the assistant when he can't type, and to hear the answer. 0023 left
voice for later.

Hermes already has both sides. It transcribes on this machine, with a dictionary of his
own names, and makes audio with the service that he chose in it. A recording of a minute
takes about 12 seconds to transcribe. An answer takes 5 to 8 seconds to be made, for 6 to
14 seconds of audio.

By its content, a recording looks like a video: the container is the same. The ones of
Safari are even taken for QuickTime.

## Decision

What he approved:

- **He records in the conversation, sends it, and reads under it what was understood.**
  Recorded messages come first. Talking with free hands is a later stage.
- **An answer is spoken by itself only when he spoke.** An answer to something that he
  wrote has a button, "Ouvir".
- **A long answer isn't spoken by itself.** Above about a minute there is only "Ouvir".
- **The audio is kept for 30 days, like the photos (0026), and the transcript stays.** The
  time of an answer that he asks to hear later counts from when its audio was made.
- **The transcription uses the dictionary that Hermes already has**, so a name is corrected
  in one place.
- **The player shows the real wave of the sound**, which he asked for afterwards.

Technical choices of ours:

- A voice is an attachment (0026) with `kind` `voice`. The device says that it is one, with
  its seconds, from 1 to 600. The content only has to be a sound, or one of the containers
  that recordings use. It is a message by itself, without text or other files.
- **The plugin transcribes before the turn starts**, and gives Hermes the same words, so it
  is done once and he sees them before the answer. What Hermes repeats in the conversation
  is left out, but only when it is exactly a transcript that is already under his voice.
- While it transcribes, the plugin goes on asking for news. It takes what can't wait: a
  stop, a tap, an answer to hear. The messages keep their order.
- **Lifeboard decides what is spoken**, when a turn ends: the last message that is worth
  telling (0024), if the last thing he sent is a voice. Not when he stopped the turn, nor
  when it ended because something restarted. The plugin tells Lifeboard that he stopped it.
- The limits are 1,200 characters by itself and 10,000 with "Ouvir". About 20 characters
  take a second, so they are 1 and 8 minutes. The signs of Markdown don't count.
- **What is covered between `||` is never spoken.** Lifeboard takes it out before the text
  leaves, so no other program has to know about it. Questions and suggestions aren't spoken
  either, because their buttons can't be heard.
- `messages.speech` says where the audio of an answer is. When it is ready, it is one more
  file of the same message. It never notifies, and never makes the conversation unread.
- The plugin makes one at a time, in up to 5 minutes, and never makes the same one twice
  because of a lost connection: only the delivery is tried again.
- **The wave is measured where the sound already is**: by the device while he records, and by
  the plugin for an answer. The server would need a program that decodes audio, opening
  files that anyone could have made, to find out what the others already know.
- The wave is stored, because the original goes away after 30 days, and because it shows
  before anything is downloaded, also offline. It is one field with 64 digits, the loudness of
  equal parts of the time compared to the loudest one. It is one measure of the sound, always
  read whole, and not something ready to draw: the screen chooses the bars. A table or JSON would
  give a structure to something that has none. A wave that makes no sense is left out, because a
  drawing isn't worth losing what he said.

| Field | Example |
| --- | --- |
| `attachments.seconds` | `6`, empty in what isn't a voice |
| `attachments.transcript` | `Regar as plantas`, empty text when nobody understood it, null until it arrives |
| `attachments.wave` | `0137ac…`, 64 digits from `0` to `f`, null when it isn't known |
| `messages.speech` | `asked`, `making` or `failed`, null when there is nothing to wait for |

### Where the content goes

- His recording stays on this machine, as long as the transcription of Hermes is a local one, as
  it is today. Another choice in Hermes would send it to that service.
- What was understood goes to the model of the assistant, as everything he writes.
- **The text of an answer that is spoken goes to the speech service set in Hermes**, without what
  is covered. An answer that isn't spoken doesn't go there.
- None of it is written to the log of Lifeboard or of the plugin, only sizes and outcomes.

Rejected:

- **The automatic voice of Hermes.** It answers every voice with audio, however long. It
  doesn't know about what is covered, and its audio would be another message, which notifies.
- **The transcript that Hermes repeats in the conversation.** It would look like something that the
  assistant said, away from the recording.
- **Making the audio in the server.** Lifeboard would need the credentials of the service, a
  second choice of service and voice, and one more thing to call.
- **A table of its own for voices.** It would repeat the sending, the 30 days, the ranges that
  Safari needs and the copy on the devices, for three more fields.
- **Playing by itself.** An iPhone doesn't allow sound without a tap, and he may not be alone.

## Consequences

- Without the assistant he can still record and send. The voice waits, without a transcript, and
  an answer that he asked to hear waits too.
- If the transcription fails, the turn goes on, and Hermes tells the model that it couldn't
  understand. He sees that under his voice.
- If the assistant restarts while it transcribes, the voice comes again. If it restarts while it
  makes an audio, that one fails, and he can ask again, which is paid again.
- If the disk fails, the recordings are lost, as the files of 0026. The daily backup (0021) has the
  transcripts and the waves.
- After 30 days, what was said and wasn't understood is gone.
- Each answer that is spoken can cost money, in the service set in Hermes.
- A transcript can be wrong, and the assistant acts on it. He sees it, and can stop the turn.
- An answer that takes more than 10 minutes to hear shows 10 minutes as its length.
- The device says that a file is a voice, so a video sent like that is stored as a sound. Only the
  owner and the assistant can send one.
- The plugin uses more parts of Hermes, which an update can change. Its test runs them, with
  small programs in the place of the services.
- Going back to the version before this one deletes the transcripts and the waves.
