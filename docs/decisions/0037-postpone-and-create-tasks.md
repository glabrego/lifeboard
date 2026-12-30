# 0037. Postpone and create tasks in the vault

- Status: Accepted
- Date: 2026-12-30

## Context

Completing a task was the only thing that Lifeboard wrote to the vault (0019). With
late tasks in a list of their own (0036), the usual answer to one is another day, and
that meant opening Obsidian. So did writing down a task while looking at its project.

## Decision

- Lifeboard also changes the date of a task, and writes new tasks in the note of an
  area or project. Both follow all the rules of 0019: only what is known is touched,
  the result is read again before it is written, a note that changed meanwhile is left
  as it is, and it only works for the owner and online.
- Postponing changes only the date, or adds one. The day can't be in the past.
- Routines aren't postponed. The next times are counted from the date, so moving one
  would move them all.
- A new task goes below the last one in the section "Tarefas" of the note, with its
  text, priority and date. A note without that section is refused, because Lifeboard
  doesn't decide how his notes are organized.
- A text that would mean something else in the note, such as the sign of a date, is
  refused.
- A task equal to an open one is refused. They couldn't be told apart to complete them,
  and it also means that trying again after losing the connection doesn't write it twice.

This amends 0019, in which completing was the only change.

## Rejected

- **Asking the assistant to do it,** as the capture does (0032). It takes seconds, needs
  the assistant to be running, and there is nothing to interpret here.
- **Editing the text, or moving a task to another project.** They touch more of the note,
  and can wait until he misses them.

## Consequences

- The very short moment of 0019, in which a change by another program could be lost, is
  now possible in more cases.
- The date it was for before isn't kept anywhere.
- The format of the plugin is written in one more place.
