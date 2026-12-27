# 0001. Record architecture decisions

- Status: Accepted
- Date: 2026-12-27

## Context

Lifeboard sat untouched from 2018 to 2026 with no record of what it was
meant to be. Whoever picks it up next, person or coding agent, should be able
to learn why it is built the way it is from the repository alone.

## Decision

Every architecture decision gets a record in `docs/decisions/`, numbered in
order, with context, decision and consequences.

- A record starts as `Proposed` and becomes `Accepted` when Guilherme
  agrees to it.
- An accepted record isn't rewritten when the decision changes. A new record
  replaces it, and the old one is marked `Superseded by NNNN`.
- Records live in the same pull request as the change they explain, whenever
  there is one.

## Consequences

- The repository explains itself without outside notes or chat history.
- This repository is public, so records never contain credentials, private
  hostnames or personal data.
- Small choices that are easy to undo don't need a record.
