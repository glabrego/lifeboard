# 0033. Say what the assistant is doing with changing phrases

- Status: Accepted
- Date: 2026-12-29

## Context

While the assistant worked, a conversation always showed the same sentence. A turn can take
minutes, and nothing told a search from a mistake, or a short wait from a long one. Lifeboard
only knew whether it was working.

## Decision

What he asked for:

- **Phrases about house elves, in one file** (`web/src/lib/phrases.ts`), in groups: searching,
  long, retrying and general, with a mischief in 5% of the general ones. When more than one
  fits, retrying goes first, then long, then searching.
- **One is drawn when the turn starts**, and another every 10 seconds or when the group changes,
  never the same twice in a row. Each conversation has its own, and it is the same in every
  place of the screen.
- **They are only for the eyes.** They aren't stored or sent to the assistant, and a screen
  reader always gets "Dobby está trabalhando".
- **The plugin tells Lifeboard the group, and nothing else.** It hears from Hermes when a tool
  starts and ends. The name of the tool and what it was asked never leave Hermes.

How it works:

- Searching stays until the next tool starts, because after a search comes reading what was
  found. A tool that isn't in the list of the ones that look for something is general. So is a
  command in the terminal, which can be anything.
- Retrying is the same tool used again after it failed, until it works. Hermes doesn't say that
  it is trying again, so this is as near as it gets.
- The device counts the 30 seconds from when it learns of the turn. The server doesn't keep the
  start, so opening the app in the middle begins to count there.
- The group is a column of the channel, emptied at the end of the turn. It has its own address,
  because news that arrive late must never say that the assistant is working.
- The plugin sends at most one change each second, because each one goes to all the devices.

## Consequences

- If this fails, or the plugin is older, the general phrases show. Nothing else depends on it.
- What a helper of the assistant does in the background isn't told.
- **Temporary conversations only have the general and the long ones.** Hermes calls the plugins
  of the profile that answers, and theirs has none (0029).
- A new tool that searches has to be added to the list in the plugin.
