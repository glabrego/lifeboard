# 0004. Lifeboard collects its own data

- Status: Accepted, with exceptions in [0008](0008-agent-assisted-ingestion.md)
  and [0009](0009-chat-with-the-assistant.md)
- Date: 2026-12-27

## Context

The machine that will run Lifeboard also runs a personal assistant that
already has access to services such as Google and Strava. Reusing the
assistant's scripts would be quick, but Lifeboard would stop updating
whenever the assistant was changed, broken or removed.

## Decision

Lifeboard is autonomous. It doesn't call the assistant, run its scripts, or
read its files, tokens or schedules.

- Each source has its own integration inside the application, with its own
  authorization.
- Lifeboard schedules its own updates.
- Notes are read directly from the Obsidian vault on disk, which is kept in
  sync by a separate service.
- When a source fails, Lifeboard shows the last data it has and when it was
  updated.

## Consequences

- Removing the assistant doesn't break Lifeboard.
- OAuth, token renewal, scheduling and error handling have to be built and
  maintained here.
- Lifeboard depends on what is written in the vault, regardless of who writes
  it. It doesn't depend on how it gets written.
- Strava replaces refresh tokens on renewal and invalidates the old one, so
  two programs can't share a token. Before building that integration, we need
  to check whether a second authorization of the same Strava app can coexist
  with the first.
