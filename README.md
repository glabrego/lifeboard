# Lifeboard

A dashboard of my life. It runs on my own machine, collects its own data, and
opens instantly on any of my devices, even offline.

It shows my daily log, tasks, workouts and coffee, read from the notes of an
Obsidian vault, and searches the log and the tasks from any screen.

## How it works

- **Obsidian vault:** the source of truth. Lifeboard reads the notes every
  minute and imports what changed. It only writes to them to complete a task, or
  to undo that.
- **API:** Rails and SQLite. It imports the data and tells each device what
  changed. The background jobs run in the same process.
- **Front end:** Svelte, in [`web/`](web). It keeps all the data on the device
  and builds every screen from it, so it never waits for the network.
- **Tailscale:** the only way in. Lifeboard listens on the local interface and
  isn't published on the internet.

The reasons are in the [architecture decisions](docs/decisions/README.md).

## Development

Requires Ruby 4.1 ([asdf](https://asdf-vm.com) installs it from
[`.tool-versions`](.tool-versions)), Node 26, SQLite and ImageMagick.

```sh
bin/setup
```

It installs the dependencies, enables the Git hooks and starts the API and the
front end at http://localhost:5173. Development uses a [made-up vault](test/fixtures/vault).
Load it with `bin/rails vault:read`.

```sh
bin/rails test          # API
npm run check           # types
npm test                # front end
npx playwright install chromium webkit
npm run build && npm run test:browser
```

## Running it with real data

```sh
bin/install /path/to/vault machine.tailnet.ts.net
bin/serve
tailscale serve --bg --https=8443 http://127.0.0.1:3400
```

`bin/install` creates the settings and the root key in `~/.config/lifeboard`.
The database lives in `~/.local/share/lifeboard`. Both are outside this folder,
and the application refuses to start if the database isn't. Keep a copy of the
root key away from the database backups.

Tasks of work can be left out on weekends and holidays. Add the name of their
area to `~/.config/lifeboard/lifeboard.env`, as `LIFEBOARD_WORK_AREA=Name`.

Changes are accepted only from one Tailscale login. Add it to the same file, as
`LIFEBOARD_OWNER=login`. Without it, Lifeboard only shows data.

After updating the code, run `bin/install` again and restart `bin/serve`.

## Adding data

1. Include `Synced` in the model and define `to_device`.
2. Add it to [`ChangeFeed`](app/models/change_feed.rb), and to the database and
   the sync in [`web/src/lib`](web/src/lib).
3. Raise `SCHEMA` on both sides, so devices start their copy over.

## Fonts

Newsreader, Schibsted Grotesk and IBM Plex Mono, under the
[SIL Open Font License](docs/licenses).
