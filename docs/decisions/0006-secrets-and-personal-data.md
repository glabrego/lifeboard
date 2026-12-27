# 0006. Keep secrets and personal data out of the repository

- Status: Proposed
- Date: 2026-12-27

## Context

Lifeboard needs its own credentials (0004), and this repository is public.
An encrypted credentials file committed here would stay in the history
forever, protected by a single key.

## Decision

- Application keys and OAuth client secrets live in a configuration directory
  outside the repository, readable only by the user that runs Lifeboard.
- OAuth tokens are stored in the database with Active Record Encryption.
- Each integration asks for the narrowest access that works, read-only
  whenever the service offers it.
- The database, logs, backups and screenshots with real data stay out of the
  repository. Seeds and test fixtures use made-up data.
- `config/credentials.yml.enc` isn't used.

## Consequences

- A leak of this repository exposes no credentials or personal data.
- Setting up a new machine means restoring that directory as well as the
  database. Without the encryption keys, the tokens can't be read and each
  service has to be authorized again.
- Any program running as the same user on the machine can still read those
  files.
