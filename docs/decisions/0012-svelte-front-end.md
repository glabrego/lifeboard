# 0012. Build the front end with Svelte

- Status: Proposed
- Date: 2026-12-27

## Context

The front end has to react to changes in the data and feel as fast as a native
application, while still opening in any browser. It reads from a database on
the device (0011) and is mostly charts, lists and filters.

React has the largest ecosystem, but it ships more code to the phone and
repeats work on each update unless it is tuned. Preact is smaller and follows
the same model. Svelte turns components into code that updates only what
changed, and has reactivity as part of the language.

## Decision

- Svelte with TypeScript, built by Vite.
- Dexie to read and write IndexedDB, the browser's database. It tells the
  screens when the data they show changes.
- All of the data is loaded into memory on opening, so changing screens
  doesn't wait for the database.
- No framework for routes or components: the few that are needed are written
  here.
- Movement between screens uses the browser's own view transitions, and is
  turned off for people who ask the system for less motion.
- Opening with a server that doesn't answer has a time limit in the tests.

## Consequences

- Little code to download, and updates that touch only what changed.
- Fewer ready-made components than React.
- Loading everything into memory is fine for tens of thousands of records.
  Longer histories, such as the full daily log, will need to be read in parts.
- It is still a web application: it can't use what the browser doesn't offer,
  such as updating in the background on an iPhone.
