# Architecture decisions

Why Lifeboard is built the way it is. See [0001](0001-record-architecture-decisions.md)
for how these records work.

| # | Decision | Status |
|---|---|---|
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions | Accepted |
| [0002](0002-rails-web-app.md) | Build Lifeboard as a Rails web app | Accepted |
| [0003](0003-tailscale-only-access.md) | Serve Lifeboard over Tailscale only | Accepted |
| [0004](0004-autonomous-data-collection.md) | Lifeboard collects its own data | Accepted |
| [0005](0005-rails-8-with-sqlite.md) | Start over on Rails 8.1 with SQLite | Accepted |
| [0006](0006-secrets-and-personal-data.md) | Keep secrets and personal data out of the repository | Accepted |
| [0007](0007-vault-as-source-of-truth.md) | Keep the Obsidian vault as the source of truth | Accepted |
| [0008](0008-agent-assisted-ingestion.md) | Ingest free text through an API, with an agent as interpreter | Accepted |
| [0009](0009-chat-with-the-assistant.md) | Chat with the assistant inside Lifeboard | Superseded by [0023](0023-conversations-in-lifeboard.md) |
| [0010](0010-offline-reading.md) | Read Lifeboard offline | Accepted |
| [0011](0011-data-on-the-device.md) | Keep the data on the device, with Rails as an API | Accepted |
| [0012](0012-svelte-front-end.md) | Build the front end with Svelte | Accepted |
| [0013](0013-daily-log-as-home.md) | Make the daily log the home screen | Accepted |
| [0014](0014-log-entries-and-cards.md) | Store the log as entries and cards | Accepted |
| [0015](0015-numbers-from-log-entries.md) | Read the numbers for the charts from log entries | Accepted |
| [0016](0016-tasks-from-project-notes.md) | Show tasks from the notes of projects and areas | Accepted |
| [0017](0017-changes-only-by-the-owner.md) | Accept changes only from the owner, and only online | Accepted |
| [0018](0018-search-on-the-device.md) | Search on the device, from every screen | Accepted |
| [0019](0019-complete-tasks-in-the-vault.md) | Complete tasks in the vault | Accepted |
| [0020](0020-calendars-from-google.md) | Show and edit events from Google Calendar | Accepted |
| [0021](0021-daily-backups.md) | Copy the database every day to a synced folder | Accepted |
| [0022](0022-weather-forecast.md) | Show the weather for the next hours | Accepted |
| [0023](0023-conversations-in-lifeboard.md) | Keep the conversations in Lifeboard, as a platform of the assistant | Accepted |
| [0024](0024-notifications.md) | Notify about the conversations, with standard web push | Accepted |
| [0025](0025-command-autocomplete.md) | Offer the commands of the assistant while he types | Accepted |
| [0026](0026-files-in-conversations.md) | Photos and files in the conversations | Accepted |
| [0027](0027-suggestions-with-buttons.md) | Suggestions with buttons, which the assistant runs | Accepted |
| [0028](0028-voice-messages.md) | Voice messages, and answers that can be heard | Accepted |
| [0029](0029-temporary-conversations.md) | Temporary conversations, answered by an assistant that can't change anything | Accepted |
| [0030](0030-channels-from-the-screen.md) | Manage the channels, and capture tasks and events, from the screen | Accepted |
| [0031](0031-larger-screens.md) | Use the width of larger screens, and change the tabs | Accepted |
| [0032](0032-quick-capture.md) | Capture from any screen, and let the assistant make the task or the event | Accepted |
| [0033](0033-what-the-assistant-is-doing.md) | Say what the assistant is doing with changing phrases | Accepted |
| [0034](0034-calendar.md) | Give the calendar its own tab, with how busy each day is | Accepted |
| [0035](0035-calendar-that-follows-the-list.md) | Fold the month into a week that follows the list of days | Accepted |
| [0036](0036-what-to-do-next.md) | Start the tasks with what to do next | Accepted |
| [0037](0037-postpone-and-create-tasks.md) | Postpone and create tasks in the vault | Accepted |
| [0038](0038-command-enter-sends.md) | Send with Command and Enter | Accepted |
| [0039](0039-work-in-progress.md) | Show the work in progress of the assistant | Accepted |
| [0040](0040-app-in-its-own-repository.md) | Keep the native app in its own repository | Accepted |
| [0041](0041-notifications-of-the-app.md) | Notify in the native app, without Apple reading it | Accepted |
| [0042](0042-reviews-and-photos-as-taken.md) | Show reviews in the log, and photos as they were taken | Accepted |
