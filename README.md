# Lifeboard

A dashboard of my life, built with Ruby on Rails. It runs on my own machine,
collects its own data, and can be read from any of my devices, even offline.

The first block is coffee: brews are read from diaries kept in an Obsidian
vault.

## How it works

- **Obsidian vault:** the source of truth. Lifeboard reads the notes every
  minute, imports what changed, and never writes to them.
- **Rails and SQLite:** the server, its database and its background jobs run
  in a single process.
- **Tailscale:** the only way in. Lifeboard listens on the local interface and
  isn't published on the internet.
- **Offline copy:** each device keeps every page, and shows how old the data is
  when the server can't be reached.

The reasons are in the [architecture decisions](docs/decisions/README.md).

## Development

Requires Ruby 4.0 and SQLite.

```sh
bin/setup
```

It installs the dependencies, enables the Git hooks and starts the server at
http://localhost:3000. Development uses a [made-up vault](test/fixtures/vault).
Load it with `bin/rails vault:read`.

```sh
bin/rails test    # Ruby tests
npm install && npx playwright install chromium webkit
npm test          # offline reading, in real browsers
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

After updating the code, run `bin/install` again and restart `bin/serve`.

## Adding a screen

Every screen must work offline: add its pages to
[`OfflineCopy`](app/models/offline_copy.rb), and make filters run in the
browser. The tests fail when a new screen is left out.

## Fonts

Newsreader, Schibsted Grotesk and IBM Plex Mono, under the
[SIL Open Font License](docs/licenses).
