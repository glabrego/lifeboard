# 0008. Ingest free text through an API, with an agent as interpreter

- Status: Proposed
- Date: 2026-12-27

## Context

Part of the vault has a fixed format, such as task lines and the tables of
coffee brews. The rest is prose: the same coffee can be written in several
ways in the daily log. Code that parses prose breaks with each new wording,
while a language model reads it well but can give different answers for the
same text.

0004 says Lifeboard doesn't call the assistant, so that it keeps working
without it.

## Decision

Lifeboard has an ingestion API, and it is the only way for an agent to add
data. Agents never access the database directly.

- Lifeboard watches the vault for changes and reads fixed formats with its
  own code.
- Changed passages in free text go to a queue. An agent interprets them and
  submits structured data through the API.
- An agent that has just written a note may submit its data right away,
  without waiting for the queue.
- Every record points to its source: the note and the passage it came from.
  Submitting the same source again updates the record instead of creating
  another one.
- The API validates every field. Incomplete or ambiguous data is stored as
  pending until Guilherme confirms it, and stays out of the charts.
- Only the kinds of notes on an explicit list are sent to the agent, starting
  with coffee entries in the daily log.
- Each agent has its own token, which can be revoked and only gives access to
  ingestion.

This is an exception to 0004: Lifeboard may call an agent to interpret text.
The agent is replaceable, and nothing else may depend on it.

## Consequences

- With no agent available, free text waits in the queue and everything else
  keeps updating.
- Any agent that can call an HTTP API can do this job.
- Reading only what changed limits cost and keeps old records stable.
- A misread passage can still produce a valid but wrong record. The link to
  the source makes it possible to check, but doesn't prevent it.
- Rebuilding the database from the vault means interpreting the free text
  again, which costs time and may not give identical results. Backups are
  still needed.
- The passages sent to the agent reach its model provider.
- Text in a note could try to give the agent instructions. The agent should
  treat passages as data and run this job with as few tools as possible.
