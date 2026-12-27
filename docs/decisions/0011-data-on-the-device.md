# 0011. Keep the data on the device, with Rails as an API

- Status: Accepted
- Date: 2026-12-27

## Context

0010 requires everything to be readable offline. The first version kept the
pages as Rails rendered them. They opened quickly, but search and filters
across subjects, which are planned, would be limited to what each page already
contained, and every new way of looking at the data would need the server.

It also asked the server first and showed the copy after four seconds without
an answer, so a bad connection made every screen slow.

## Decision

Devices keep the data, and build the screens from it.

- Rails is only an API. It reads the sources, stores the data and says what
  changed. It doesn't render pages.
- The front end is a separate application in `web/`, built into static files.
  The two only share the API, which has a version in its address.
- Screens always read the copy on the device, never the network. Updates happen
  in the background and appear on their own.
- Each device asks for what changed after the last point it has. Deleted
  records are part of the changes.
- The answer identifies the database and the shape of the data. When either is
  different, the device starts its copy over.
- The application itself is also kept on the device. A new version is
  downloaded in the background and used the next time Lifeboard is opened.
- Both are served from the same address, so there is no cross-origin access to
  allow.

This replaces the parts of 0002 and 0010 in which the server renders pages and
is asked before the copy. The rest of both still applies.

## Consequences

- Opening Lifeboard and moving between screens doesn't depend on the
  connection.
- Search and filters can use all the data, on any screen, offline.
- The front end can change, or be replaced, without touching the API, and
  other clients can use the same API.
- For a moment after opening, a screen can show the data from the last update.
- There are two applications to maintain, in Ruby and in TypeScript, and
  changes to the shape of the data involve both.
- Records changed without Active Record callbacks don't reach the devices.
- After restoring a database backup, its identity has to be changed so devices
  start over.
