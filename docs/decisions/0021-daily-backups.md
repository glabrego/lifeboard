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

- Lifeboard copies its own database once a day, compressed and encrypted, to a
  folder chosen in its settings, `LIFEBOARD_BACKUP_DIR`. The folder should be one
  that is synced elsewhere, such as iCloud Drive. Lifeboard doesn't talk to the
  storage service.
- The job runs every hour and does nothing if the day already has a backup, so a
  machine that was off still makes it later, and failures are tried again.
- The whole copy is encrypted before it reaches the folder, with AES-256-GCM and a
  key derived from the root key (0006). Without it, the copy can't be read, and a
  changed one is refused.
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
- Whoever gets into the synced folder sees only the dates and sizes of the
  backups.
- Without the root key, no backup can be restored. What is written only in
  Lifeboard would be lost if the machine and the saved key were lost together.
- The database in use isn't encrypted as a whole. The key would have to be on the
  same machine to open it, so what protects it there is the encryption of the disk.
- Lifeboard knows the backup is in the folder, not that it was uploaded.
