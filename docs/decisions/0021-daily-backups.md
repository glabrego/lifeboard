# 0021. Copy the database every day to a synced folder

- Status: Accepted
- Date: 2026-12-27

## Context

Until the calendar (0020), almost everything in the database could be made again
from the vault (0007). Now it also has what is written only in Lifeboard: titles,
places and notes of events, and the permission given to Google. Decision 0006
asks for backups of the database and of the root key in separate places, without
saying how.

## Decision

- Lifeboard copies its own database once a day, compressed, to a folder chosen in
  its settings, `LIFEBOARD_BACKUP_DIR`. The folder should be one that is synced
  elsewhere, such as iCloud Drive. Lifeboard doesn't talk to the storage service.
- The job runs every hour and does nothing if the day already has a backup, so a
  machine that was off still makes it later, and failures are tried again.
- Each copy is taken by SQLite while Lifeboard is in use, checked, and read back
  before it replaces anything.
- The last 14 days are kept, and the first backup of each of the last 12 months.
- The root key is kept by hand in a password manager. `bin/root-key` copies it
  without showing it, and checks the saved copy. It is never part of a backup.
- `bin/restore` puts a backup back and gives the database a new identity, so
  devices start their copies over (0011).
- Images and the queue of jobs aren't included, because they can be made again.
- The Aparelho tab says when the last backup was made, and every screen warns when
  it is more than two days old.

## Consequences

- Up to a day of changes can be lost.
- The credentials in a backup are useless without the root key. The rest of it,
  including the text of the log, can be read by whoever gets into the synced
  folder.
- Lifeboard knows the backup is in the folder, not that it was uploaded.
- A lost root key only costs entering the credentials and authorizing again.
