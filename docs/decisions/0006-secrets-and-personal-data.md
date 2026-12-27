# 0006. Keep secrets and personal data out of the repository

- Status: Accepted
- Date: 2026-12-27

## Context

Lifeboard needs its own credentials (0004), and this repository is public.
An encrypted credentials file committed here would stay in the history
forever, protected by a single key.

## Decision

- OAuth client secrets and tokens are stored in the database with Active
  Record Encryption. Client secrets are entered in Lifeboard's own settings
  page.
- One root key stays outside both the database and the repository, in a file
  readable only by the user that runs Lifeboard. The encryption keys and
  `secret_key_base` are derived from it. It can't live in the database,
  because it is what opens the database's encrypted fields.
- Backups of the database and of the root key are kept in separate places.
- Each integration asks for the narrowest access that works, read-only
  whenever the service offers it.
- The database, logs, backups and screenshots with real data stay out of the
  repository. Seeds and test fixtures use made-up data.
- `config/credentials.yml.enc` isn't used.

Three safeguards keep data out of Git:

1. The database with real data lives in a data directory outside the project
   folder, so `git add` can't reach it. In production, the application refuses
   to start if the database path is inside the project folder.
2. `.gitignore` covers database, backup and credential files, including the
   development and test databases.
3. A pre-commit hook in `.githooks/` blocks database files, even renamed, and
   anything that looks like a credential. `bin/setup` enables it in each
   clone.

Only the structure of the database is committed: migrations and the schema
file.

## Consequences

- A leak of this repository exposes no credentials or personal data.
- A copy of the database alone doesn't reveal the credentials. Only the
  credentials are encrypted, though: the rest of the personal data in it is
  readable.
- There is a single secret to protect outside the application. Setting up a
  new machine means restoring it and the database.
- If the root key is lost, the credentials have to be entered again and each
  service authorized again. The remaining data isn't affected.
- The hook only protects clones where it is enabled, can be skipped with
  `--no-verify`, and recognizes known patterns, not every possible secret or
  piece of personal data.
- Any program running as the same user on the machine can still read both the
  key and the database.
