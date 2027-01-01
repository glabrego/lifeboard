# 0040. Keep the native app in its own repository

- Status: Accepted
- Date: 2026-12-31

## Context

A native app for iPhone and iPad is taking the place of the web version. It began in a folder here, and never reached
this repository on GitHub. It has another language, other tools and its own versions, and it stays on the phone until
it is installed again. Each change to it would also run the browser tests, which take about 25 minutes.

## Decision

- He asked to separate the code of the server from the code of the app. The app is in `lifeboard-app`, which is private.
- Here stay the server, the plugin of the assistant, and the web version until it is retired.
- **What the two agree on is written here**, in [`docs/devices.md`](../devices.md), and a test fails when the server stops
  sending something of it. Here, because the server is the one that can break an app that is already installed.
- The server goes first, and what an installed app reads never goes away without raising the number of the shape of the
  data (0011).
- Decisions about the app are recorded in its repository. The ones about data, the assistant and the conversations stay here.

Rejected:

- **One repository, with tests only for what changed.** Two histories and versions would stay mixed, and the app couldn't be
  private.
- **Code generated from a description of the API.** There are few addresses, and one person reads both sides.

## Consequences

- Something that needs both sides is two changes, in order.
- The test here only knows the fields that are written in it. What a field means can still change without anything
  failing. The tests of the app against this server show that, when somebody runs them.
- When the web version is retired, it leaves this repository without touching the app.
