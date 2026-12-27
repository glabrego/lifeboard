# 0003. Serve Lifeboard over Tailscale only

- Status: Accepted
- Date: 2026-12-27

## Context

Lifeboard gathers personal data in one place. Opening it from any browser
would mean putting it on the public internet behind a login. Opening it only
from Guilherme's own devices can be done over his Tailscale network.

## Decision

Lifeboard starts out reachable only through Tailscale. The application
listens on the local interface, and Tailscale Serve provides HTTPS inside the
private network. It isn't published on the internet.

## Consequences

- There is no public address to attack.
- A device needs Tailscale to open Lifeboard, so a borrowed computer won't
  work.
- Opening it to any browser later requires a new record covering login,
  sessions and exposure. The application itself wouldn't need a rewrite.
