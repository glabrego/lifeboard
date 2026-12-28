# 0027. Suggestions with buttons, which the assistant runs

- Status: Accepted
- Date: 2026-12-28

## Context

Some messages of the assistant are lists of things that he may want: create this task,
make this filter. Each one is decided by itself, some now and others days later. A
question (0023) has one set of buttons for the whole message, which goes away with the
first tap, and it is only worth something while the assistant waits for the answer.

What a suggestion does is outside Lifeboard: a note, an e-mail, a filter. It can take
minutes, and fail.

## Decision

- **A suggestion is a question that has its own text and an outcome**, in the same
  tables. A message can have up to 25 of them. The tap, the first answer that counts, the
  delivery until it is confirmed and the copy on the devices are the ones of 0023.
- Its key starts with `action:`, and the value of its button is the name of what has to
  run. The plugin gives that name to one program, chosen in its settings, as the only
  argument and without a shell.
- **The assistant runs it, and Lifeboard only records the tap** and what came of it, so
  Lifeboard still never calls anything of the assistant (0004, 0023).
- **It runs without asking again.** The text above the button says what happens, and a
  second question for each of 25 suggestions would be tapped without reading.
- One runs at a time, in the order of the taps, because two of them may write to the same
  note. They are apart from the messages, which never wait for them. Each can take 10
  minutes, and is then ended with everything that it started.
- The plugin only starts one after Lifeboard knows that it is running, and tells how it
  ended until Lifeboard answers. That way a lost connection doesn't run it twice.
- **What was interrupted has failed, and isn't tried again by itself.** When the assistant
  starts again, or finds Lifeboard again, it says what it still has. Nobody knows how far
  the others got, and an e-mail could be sent twice. He is told to check first, and can
  tap again. One that he didn't tap stays open for days, across restarts.
- What failed opens again. What is done is final, and what was closed never opens again. A
  late or repeated outcome doesn't undo a newer tap.
- `done` is also accepted without a tap, because he can do the same thing somewhere else.
- A message with suggestions is one notification, at once (0024), and none if all of them
  are closed by then. The end of one isn't told, because he has just tapped it.
- A long result is cut instead of refused, so that an end is never lost. Texts and results
  aren't written to the log, and the plugin only logs the exit code.

| Field of `questions` | Example |
| --- | --- |
| `position` | `2`, the place in the message |
| `text` | `**Water bill.** Creates a task for the 6th.`, empty in the questions of 0023 |
| `outcome` | `running`, `done` or `failed`, empty until it starts |
| `result` | `Task created` |

Rejected:

- **A table of their own.** It would repeat the tap, the options, the delivery and the
  copy on the devices, for four more fields.
- **One message for each suggestion.** A list of ten would be ten messages and ten
  notifications, and what they have in common would have no place.
- **Running from Rails.** Lifeboard would need the credentials and tools of the assistant,
  and a flaw in it would reach them directly.
- **Trying again after a restart.** See above: it can't be known what was already done.

## Consequences

- Who has the key of the assistant can write any text above a button, also one that isn't
  true, and he could tap it. Only what the program accepts can run, so it has to know each
  name, and never take the name for a path or a command.
- The program has to refuse what was already done. A tap that was in line runs even if the
  same thing was done somewhere else meanwhile.
- After a restart, one that had finished without telling shows as failed, and one that was
  still in line does too, although it never started. The sentence is the same, because
  Lifeboard can't tell them apart.
- While the assistant is off, a tap waits, and runs when it is back.
- One that takes long delays the other suggestions, up to 10 minutes each.
- Going back to the version before this one deletes the suggestions, because a button
  without its text wouldn't say what it does. The messages stay.
