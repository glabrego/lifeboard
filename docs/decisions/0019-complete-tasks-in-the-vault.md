# 0019. Complete tasks in the vault

- Status: Accepted, amended by [0037](0037-postpone-and-create-tasks.md)
- Date: 2026-12-27

## Context

Lifeboard shows the tasks written in the vault (0016), and completing one meant
opening Obsidian. The vault stays the source of truth (0007), so completing a
task in Lifeboard means changing the note.

Obsidian Sync copies each note to every device, and other programs also write to
the vault. A wrong write spreads in seconds and is hard to notice, so it is worse
than a refused one.

## Decision

- Completing a task is the only thing Lifeboard writes to the vault. It changes
  the line of that task, the same way the Tasks plugin for Obsidian does. The rest
  of the note stays the same, byte by byte, including `updated-at`.
- The next occurrence of a routine goes on the line above, without the
  description, as in the plugin. Its date is calculated with the plugin's rules.
- What Lifeboard doesn't know how to keep is refused, not guessed: other
  recurrence rules, routines with scheduled or start dates or with dependencies,
  and other kinds of checkbox. The vault doesn't use any of them today.
- The task is looked for in the note at that moment, by everything Lifeboard knows
  about it except the description. If it isn't there exactly once, nothing is
  written.
- Undoing is for a wrong tap, so it works only on the day the task was completed.
  In a routine it also removes the next occurrence, if that is still exactly what
  was written.
- The new note is prepared outside the vault and takes the place of the old one at
  once, with its permissions and creation date. Right before that, the note is
  compared with what was read. A note is never created.
- Reading the tasks and changing them take turns, with a lock on the folder of the
  vault. The note is read again before the next one has its turn.
- Only the owner can do it, and only online (0017).

This amends 0007 and 0016, in which data only flowed from the vault.

## Consequences

- Between the last comparison and the replacement there is a very short moment in
  which a change made by another program would be lost. The lock is only
  Lifeboard's, and the other programs don't know about it.
- When the vault is on another volume, the note is changed in place, and another
  program could read it half written.
- A line that the plugin would rewrite in its own order, with signs in unusual
  places, keeps the order in which it was written.
- A monthly routine due on the 31st moves to the last day of a shorter month and
  stays on that day afterwards, as in the plugin.
- Two equal tasks in the same note have to be completed in Obsidian.
- Completing an old routine that counts from the due date can leave the next one
  already late, as in the plugin.
- Changes in the format of the plugin have to be followed here.
