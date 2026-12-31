# 0039. Show the work in progress of the assistant

- Status: Proposed
- Date: 2026-12-31

## Context

Some of what he asks takes hours, and the assistant can give parts of it to helpers that work in
parallel. Meanwhile a conversation only said that it was working (0033), and nothing of the helpers.
To know who was doing what, what had stopped, or when it would end, he had to ask, and that interrupts
the assistant.

## Decision

What he asked for:

- **A card in the conversation where he asked for the work**, when two or more helpers work in
  parallel, or when the assistant declares a long job.
- One line for each helper, with what it does now and its steps, and no percentage. A tap opens the
  steps and the pictures of what was made.
- It says when a helper stopped, and why. When the job ends, one line is left.
- **It is clear about how long it takes**, with an estimate of when it ends.
- It is only in the native app. The web version is being retired and gets no screen for it.

Technical choices of ours:

- **The path is a file, then the plugin, then Lifeboard, then the devices.** A command,
  `integrations/hermes/jobs.py`, writes one file for each job. The plugin looks at them every 2
  seconds and sends each one that changed, whole. The devices get it in the feed of 0011.
- **A file and not the network, because a helper never gets the key of Lifeboard.** With it, a helper
  could read what he writes and answer in the place of the assistant. A file also works while
  Lifeboard is away, and is still there after Hermes restarts.
- The command is one file with only the standard library, because the helpers run it with whatever
  Python there is. It writes a new file and puts it in the place of the old one, under a lock, since
  helpers write at the same time. The plugin uses the same functions, so the file is the only truth.
- **The whole job is sent each time, and the same one again changes nothing.** News can be lost,
  repeated or late, and the next one makes it right. Only a real change goes to the devices.
- **The device computes the end, and nobody stores it.** A step that takes longer than its estimate has
  to move the end without any news arriving. Stored, it would be wrong a minute later, and the server
  would have to send a change every minute. The rule is:
  - what is left of a helper is its current step, less the time since the one before, but never less
    than a fifth of the step nor than 2 minutes, plus the steps after it;
  - what is left of the job is the largest of these, plus the helpers that only start after the others,
    one after another;
  - it shows rounded up to 5 minutes. When a helper is stopped, or a step has no estimate, it says that
    there is no prediction, because any number would be made up.
- **Hermes says when a helper starts and ends.** One whose goal has the line `Job: <key> / <name>` is
  that part of a job: done if it completed, and stopped otherwise. If the helper itself had already said
  that it stopped, that stays, because Hermes calls complete any helper that ended its answer.
- **Two or more helpers without that line, at the same time in a conversation, become a job by
  themselves**, called "Agente 1", "Agente 2", without steps or an end. It ends with the last of them.
- **The goal, the tools and the session of a helper never leave Hermes**, and aren't in the file or in
  the log. They can have anything that he wrote. The file only has a mark of the process that was running
  the helper, which isn't sent.
- After a restart of Hermes the helpers are gone, so the ones with the mark of another process are
  stopped, with that reason. The others may be the assistant itself, and stay as they were.
- A picture is announced with its helper and sent after it, once. Lifeboard only keeps a copy 960 pixels
  wide, made as the ones of 0026, in a folder of its own. The file of the job only has its path.
- **A deleted channel takes its jobs away.** What the assistant still says of them is refused, and
  doesn't go to the main channel as its messages do (0030): he deleted the subject.
- A job is deleted 30 days after its end, in Lifeboard by the job of 0026, and its file by the command
  or the plugin.
- **The number of the shape of the data (0011) stays the same.** The native app refuses another number,
  and keeps a collection that it doesn't know without reading it. The web version did not: it stopped
  updating. Now it leaves out what it has no table for.

| Table | Fields |
| --- | --- |
| `jobs` | `channel_id`, `key`, `title`, `started_at`, `ended_at`, `note`, `problem` |
| `job_helpers` | `name`, `state`, `now`, `now_at`, `after`, `started_at` |
| `job_steps` | `name`, `minutes`, `done_at` |
| `job_shots` | `key`, made by the command, and `digest`, empty until the picture arrives |

Rejected:

- **Giving the helpers the key**, or an address without one. See above.
- **Reading the progress from what the helpers write or from their tools.** It would send away what they
  were asked, and guess the rest.
- **A tool of Hermes in the place of the command.** The helpers that are other programs, and scripts,
  couldn't use it.
- **A percentage, or a countdown.** Both look exact, and this is a guess that changes.
- **Asking a model for the estimate** at every change. It costs time and money, and the assistant already
  knows the steps when it starts.
- **Messages in the conversation, one for each step.** They would push the subject away and notify him.
- **Waiting for the system to say that a file changed.** It works in a different way on each system, and
  2 seconds are enough for steps of minutes.
- **Raising the number of the shape of the data.** The app on his phone would stop updating until he
  installed another one.

## Consequences

- **What is lost when a part fails:**
  - the helper forgets to use the command: the card shows its last news, with their age, and the
    estimate stretches. Nothing else notices;
  - the command fails: it says why in one line, and the work goes on without the card being right;
  - the plugin or Hermes is off: the files stay, and are sent when it comes back;
  - Lifeboard is away: the plugin tries every 2 seconds, and sends how things are by then;
  - a file is broken: that job stays as it was, and the others go on;
  - the disk is lost: the backup (0021) has the jobs, and not their pictures.
- **The estimate is as good as the minutes that the assistant gave.** With steps that nobody reports, it
  stays a fifth of the step away until somebody does.
- **Hermes only says that helpers ended when all the ones called together have ended**, if the assistant
  waits for them or puts them in a group. Without a job that they report to, they all end at once in the
  card. Helpers in the background, without a group, end one by one.
- A helper that Hermes prepared and never ran has no end. Its card stays open until Hermes restarts.
- If Hermes is set to give a helper another session when its history gets too long, which isn't the
  default, the end of that helper isn't recognized.
- A picture that is moved or deleted before the plugin gets to it, about 2 seconds, is left out. One
  written again in the same place is sent as it is by then.
- A job for a channel that doesn't exist shows nowhere. The command can't know, and only the log of Hermes
  says it.
- A job that nobody ends stays open, also when its file is deleted by hand. Only `end`, or deleting the
  channel, closes it.
- A page of the web version that was already open when Lifeboard was updated stops updating, as if it were
  offline, until it is opened again.
- Whoever can write in the folder of Hermes can write anything in a card. They could already do more
  than that.
