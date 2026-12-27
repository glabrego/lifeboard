# 0005. Start over on Rails 8.1 with SQLite

- Status: Proposed
- Date: 2026-12-27

## Context

The repository holds an empty application generated in 2018 with Rails 5.2,
Ruby 2.5 and PostgreSQL. It has no routes, models or screens. Lifeboard has
one user and runs on one machine.

## Decision

Generate a new Rails 8.1 application in this repository, keeping the Git
history, instead of upgrading the 2018 skeleton. Use SQLite as the database
and Solid Queue for background jobs.

## Consequences

- There is no database server or Redis to run and update.
- A backup covers the database files.
- Moving to several machines later would require another database.
- The committed `.env.development`, which only configures PostgreSQL, goes
  away.
