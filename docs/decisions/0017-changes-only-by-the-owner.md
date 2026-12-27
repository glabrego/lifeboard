# 0017. Accept changes only from the owner, and only online

- Status: Accepted
- Date: 2026-12-27

## Context

Until now Lifeboard only showed data. Settings, tasks and events need it to
change things, some of them outside its own database: a note in the vault or an
event in a calendar. Being on the private network (0003) isn't enough for that,
because other people and devices can be allowed on it.

## Decision

- Requests that change something, and the ones about settings, are accepted only
  with Guilherme's Tailscale login, added by Tailscale Serve. The server checks
  it on every request. The login is a setting of the server, and without it
  nobody can change anything.
- They also need a header that only Lifeboard's own pages can send, so a page of
  another site open in the same browser can't make changes.
- Offline is still only for reading (0010). A change that can't be sent isn't
  kept for later, because by then the note or the event may be different.
- The screen shows a change after the server confirms it. The new data arrives
  the same way as any other (0011).
- A refused change says why, and nothing is overwritten to make it fit.

## Consequences

- Tagged devices have no login on Tailscale, so they can only read.
- Anyone with an unlocked device signed in as Guilherme can make changes.
- Programs on the machine that runs Lifeboard could forge the login. They can
  already read and write the same files.
- When the connection drops in the middle, the screen can't tell if the change
  was made until the next update.
