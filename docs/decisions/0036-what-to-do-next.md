# 0036. Start the tasks with what to do next

- Status: Accepted
- Date: 2026-12-30

## Context

The tab of tasks was one long list, by priority, with what was late among what was
for today. Finding what to do meant reading all of it, the priority was one more word
in small letters, and a task without a date never appeared.

## Decision

- The tab answers one question: what to do next. It shows one task apart, the most
  urgent, and of two equally urgent the oldest. He can ask for another one, which
  changes nothing in the task.
- The others are grouped by area and, inside it, by project. Each area can be folded,
  and each device remembers which.
- What is late has a list of its own. A switch puts it back among what is for today,
  with the day it was for. It is never hidden, because a late task that isn't seen is
  a lost one.
- Routines are small buttons, away from the rest. One tap completes them.
- What was done today is at the end, open, to undo a wrong tap.
- The circle that completes a task has the color of its priority, as he was used to in
  Todoist. The color is never the only sign: the name of the button says it too.
- Each area and project has its own page, with everything that is open, also without a
  date, and what was done. The tab has only what has a date that is near.
- With room for two columns, what is late is beside the rest, and an open project takes
  its place.

## Rejected

- **Grouping only by project.** Most projects have one task on a given day, so there
  were almost as many headings as tasks.
- **Every open task in the tab, by project.** It is the question of another moment, and
  it would bring back the long list.
- **An order made by the assistant.** Lifeboard has to work without it (0004), and he
  couldn't tell why a task was first.

## Consequences

- With most tasks without a priority, what is next is mostly the oldest one.
- Lists of late tasks only mean something if nothing moves their dates by itself.
- A project without anything near is only reached from the list of all projects or
  from its area.
