# Lifeboard

A dashboard of my life. It runs on my own machine, collects its own data, and
opens instantly on any of my devices, even offline.

It shows my daily log, tasks, workouts and coffee, read from the notes of an
Obsidian vault, and events from Google Calendar. The log, the tasks, the
events and the conversations with my assistant can be searched from any screen.

## How it works

- **Obsidian vault:** the source of truth. Lifeboard reads the notes every
  minute and imports what changed. It only writes to them to complete, postpone
  or create a task, or to undo the first.
- **Google Calendar:** optional. Lifeboard reads events every five minutes, and
  changes them in Google when asked to.
- **Open-Meteo:** the weather for the next hours, in the last city of the weather
  line of the daily notes. It needs no account.
- **Assistant:** optional. Conversations with [Hermes](https://github.com/NousResearch/hermes-agent),
  which connects to Lifeboard through a [plugin](integrations/hermes), with photos,
  files and voice both ways. Its answers can also arrive as notifications.
- **API:** Rails and SQLite. It imports the data and tells each device what
  changed. The background jobs run in the same process.
- **Front end:** Svelte, in [`web/`](web). It keeps all the data on the device
  and builds every screen from it, so it never waits for the network.
- **Native app:** for iPhone and iPad, in a repository of its own, and it is taking the place
  of the front end. What it counts on is in [`docs/devices.md`](docs/devices.md).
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

To try the calendar without a Google account, run a made-up one and point the
API to it. The client is `made-up-client` and the secret `made-up-secret`.

```sh
bundle exec ruby test/support/fake_google.rb 3600
LIFEBOARD_GOOGLE_URL=http://127.0.0.1:3600 bin/rails server
```

The weather has one too: `test/support/fake_weather.rb`, with
`LIFEBOARD_WEATHER_URL`. So do notifications: `test/support/fake_push.rb`, with
`LIFEBOARD_PUSH_URL`.

## Running it with real data

```sh
bin/install /path/to/vault machine.tailnet.ts.net
bin/serve
tailscale serve --bg --https=8443 http://127.0.0.1:3400
```

`bin/install` creates the settings and the root key in `~/.config/lifeboard`.
The database and the files of the conversations live in `~/.local/share/lifeboard`.
Both are outside this folder, and the application refuses to start if the database
isn't.

Tasks of work can be left out on weekends and holidays. Add the name of their
area to `~/.config/lifeboard/lifeboard.env`, as `LIFEBOARD_WORK_AREA=Name`.

Changes are accepted only from one Tailscale login. Add it to the same file, as
`LIFEBOARD_OWNER=login`. Without it, Lifeboard only shows data.

After updating the code, run `bin/install` again and restart `bin/serve`.

## Backups

Add a folder that is synced elsewhere to `~/.config/lifeboard/lifeboard.env`, as
`LIFEBOARD_BACKUP_DIR=/path/to/folder`. Lifeboard copies the database to it once a
day, encrypted. **Without the root key no backup can be restored**, so keep it in
a password manager:

```sh
bin/root-key copy     # to the clipboard, for 90 seconds
bin/root-key check    # compares the saved copy with the key in use
```

The photos and files of the conversations aren't in it. If the disk fails they are lost,
except what was saved to the vault.

To restore on a new machine, run `bin/root-key save` before `bin/install`. Then,
with Lifeboard stopped:

```sh
bin/restore /path/to/folder/lifeboard-2030-01-10.sqlite3.gz.sealed
```

## Connecting Google Calendar

It needs `LIFEBOARD_OWNER`, and a client of your own in
[Google Cloud](https://console.cloud.google.com):

1. Create a project and enable the **Google Calendar API** in it.
2. In **Google Auth Platform**, fill in the branding, choose **External** as the
   audience, and publish the app. In testing, the permission expires every seven
   days. It doesn't need verification for your own use.
3. In **Clients**, create one of type **Web application**. Under **Authorized
   redirect URIs**, add the address shown in Lifeboard, in Aparelho:
   `https://machine.tailnet.ts.net:8443/api/v1/google/callback`.
4. Copy the client ID and the client secret to the same screen, save, and authorize.
   Google warns that the app isn't verified, because it is yours. Allow both
   permissions.

The main calendar and the ones shared only as free or busy are followed from the
start. The others can be chosen in the same place.

## Talking to the assistant

It needs `LIFEBOARD_OWNER`, and Hermes on the same machine. Whoever writes there can
make the assistant run commands, so read [0023](docs/decisions/0023-conversations-in-lifeboard.md)
first.

1. Load the settings, create the first channel and save a key for the assistant:

   ```sh
   set -a; . ~/.config/lifeboard/lifeboard.env; set +a; export RAILS_ENV=production
   bin/rails "chat:channel[general,General]"   # the main one
   bin/rails "chat:access[$HOME/lifeboard-key]"
   ```

2. Copy `integrations/hermes` to `~/.hermes/plugins/lifeboard`, and add the key to
   `~/.hermes/.env` as `LIFEBOARD_CHAT_TOKEN`, with `LIFEBOARD_CHAT_ALLOWED_USERS=owner`.
   Delete the file with the key.
3. In `~/.hermes/config.yaml`, add `lifeboard` to `plugins.enabled`, and:

   ```yaml
   streaming:
     enabled: true
   platforms:
     lifeboard:
       enabled: true
       extra:
         host: machine.tailnet.ts.net
         channel_prompts:
           general: Instructions for this channel.
   ```

4. Restart the gateway of Hermes.

Typing `/` in a conversation lists the commands and skills of Hermes. The plugin sends
the list when it connects, and again when it changes.

### Channels and temporary conversations

He creates, renames and deletes channels in Lifeboard. Each one can have instructions for the
assistant, which are added to its `channel_prompts`. The key of a channel comes from its
name and never changes, so scripts and scheduled messages can use it. The first channel is the
main one and can't be deleted. What is still sent to a deleted channel arrives there.
The reasons are in [0030](docs/decisions/0030-channels-from-the-screen.md).

A temporary conversation is for a few questions. It is deleted 7 days after its last message,
also from the history of Hermes. A separate profile of Hermes, called `temporary`, answers it,
without access to notes, files or commands. The reasons, and what still remains after deleting,
are in [0029](docs/decisions/0029-temporary-conversations.md).

What he captures as a task or an event goes to the channel with the key `notas`, or to the main one,
and the assistant creates it with the skills that it already has for that, one at a time.

Until all of this is set in Hermes, nobody answers the temporary conversations, and he is told so there:

1. Create the profile, with the name `temporary`: `hermes profile create temporary`. In its
   `config.yaml`, list what these conversations may do, such as searching the web, in
   `platform_toolsets.lifeboard`. Without that list they have the default tools. **What they can do is
   decided there, and not by the plugin.** Turn on `streaming` there too, but not the platform `lifeboard`.
2. In `~/.hermes/.env`, let the user that these messages come from in, with
   `LIFEBOARD_CHAT_ALLOWED_USERS=owner,temporary`.
3. In `~/.hermes/config.yaml`, send that user to the profile:

   ```yaml
   gateway:
     multiplex_profiles: true
     profile_routes:
       - name: lifeboard-temporary
         platform: lifeboard
         user_id: temporary
         profile: temporary
   ```

4. Restart the gateway.

The plugin asks the gateway who would answer before each message. What starts with `/` there is text.

### Files

Each photo or file can have up to 100 MB. The originals are deleted 30 days after they
were sent, and a small copy of each photo stays. The reasons are in
[0026](docs/decisions/0026-files-in-conversations.md).

### Voice

A voice that he records is transcribed by Hermes, on the same machine unless it is set to use a
service, and the text shows under it. The answer to it can be heard too, when it takes up to about
a minute. Any other answer of up to 10,000 characters has a button for that. **The text of what is
spoken goes to the speech service set in Hermes**, in `tts`, except what is between `||`.

It needs `ffmpeg` where Hermes runs. Leave `voice.auto_tts` of Hermes off, or each answer comes twice.
The plugin takes the sound without compression and makes an AAC of 128 kbps. Hermes refuses more than
10 MB of it, about three and a half minutes, so set `tts.delivery_profiles.default.max_file_bytes` to
41943040 for the long answers.
The audio is deleted after 30 days, and the transcript stays. The reasons are in
[0028](docs/decisions/0028-voice-messages.md).

### Suggestions with buttons

A message can have up to 25 suggestions, each with its own text and buttons. Tapping one
runs it at once, and its result takes the place of the buttons. A script on the same machine
sends them with the key of the assistant, to `POST /api/v1/assistant/messages`:

```json
{ "channel": "general", "text": "", "questions": [ {
  "key": "action:a2660f94", "text": "**Water bill.** Creates a task for the 6th.",
  "options": [ { "label": "Create task", "value": "a2660f94", "style": "primary" } ]
} ] }
```

The plugin gives the `value` to a program of yours, as its only argument. Add it to
`platforms.lifeboard.extra`:

```yaml
action_command: /path/to/program
```

Exit code 0 is done, and anything else is failed. The last line that it writes, to stdout or
to stderr when it fails, is the result that shows. It should accept only the names that it
knows, and refuse what was already done. When the same thing was done somewhere else, tell
Lifeboard with `PATCH /api/v1/assistant/questions/action:a2660f94` and
`{ "outcome": "done", "result": "…" }`. The reasons are in
[0027](docs/decisions/0027-suggestions-with-buttons.md).

### Work in progress

A long job of the assistant has a card in the conversation where he asked for it, only in the native
app. The assistant and its helpers say how it goes with a command that comes with the plugin:

```sh
jobs=~/.hermes/plugins/lifeboard/jobs.py
python3 $jobs start garden --channel general --title "New garden" --helper "Beds: Measure=20, Dig=30" --after "Dobby: Join=15"
python3 $jobs now garden "Beds" "Measuring the ground"
python3 $jobs step garden "Beds"
python3 $jobs end garden
```

`--help` has the other ones. The numbers are minutes, and tell when the job should end. A helper
whose goal has the line `Job: garden / Beds` is done, or stopped, when Hermes says that it ended. Two
or more helpers without it, at the same time in a conversation, get a card by themselves. The reasons
are in [0039](docs/decisions/0039-work-in-progress.md).

### Testing the plugin

`integrations/hermes/test_adapter.py` tests the plugin with a Lifeboard made for that, and
`integrations/hermes/test_jobs.py` the command, with any Python since 3.9 and nothing else.

### Notifications

In Lifeboard, open Aparelho and turn them on in each device. An iPhone only allows
them after Lifeboard is added to the Home Screen and opened from there. Each channel
can be silenced in the same place.

The server sends them through the services of Apple, Google or Mozilla, encrypted, so
it needs to reach the internet. The first address in `LIFEBOARD_HOSTS` is given to them
as the contact. The reasons are in [0024](docs/decisions/0024-notifications.md).

The native app needs a key of Apple, for which the system's `curl` has to speak HTTP/2:

1. In the developer account of Apple, create a key with Apple Push Notifications service, and
   download it. It can be downloaded only once, so keep it in a password manager.
2. Load the settings, as above, and save it. Then delete the file.

   ```sh
   bin/rails "push:key[/path/to/AuthKey_<KEY ID>.p8,<TEAM ID>]"
   ```

3. Turn notifications on in the app, and send a test. It says what Apple answers for each device,
   and 200 is right.

   ```sh
   bin/rails push:test
   ```

A script on the same machine sends a reminder with `"reminder": true`, in the same request as a
suggestion. It notifies even while the assistant is working there. The reasons are in
[0041](docs/decisions/0041-notifications-of-the-app.md).

## Adding data

1. Include `Synced` in the model and define `to_device`.
2. Add it to [`ChangeFeed`](app/models/change_feed.rb), and to the database and
   the sync in [`web/src/lib`](web/src/lib).
3. Raise `SCHEMA` on both sides, so devices start their copy over.

## Fonts

Newsreader, Schibsted Grotesk and IBM Plex Mono, under the
[SIL Open Font License](docs/licenses).
