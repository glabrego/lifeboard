# 0009. Chat with the assistant inside Lifeboard

- Status: Superseded by [0023](0023-conversations-in-lifeboard.md)
- Date: 2026-12-27

## Context

Guilherme talks to his assistant through a messaging app. Having the
conversation inside Lifeboard would put questions and answers next to the
data, and let him record things in natural language from the same screen.

The assistant offers an HTTP API with streaming, saved conversations and
approval requests. Requests to that API run with the assistant's full set of
tools, including a terminal on the machine that runs Lifeboard. Whoever
reaches the chat can therefore control that machine.

0003 limits access to the private network but has no login, so every user and
device allowed on that network would reach the chat.

## Decision

Lifeboard gets an optional chat with the assistant, built after the first
screen works with real data.

- The browser talks only to Lifeboard. The Rails server calls the assistant's
  API on the local interface, and its key never reaches the browser. The key
  is stored as described in 0006.
- The chat accepts only Guilherme's Tailscale login, checked on the server for
  every request through the identity headers added by Tailscale Serve. With no
  identity, or a different one, access is denied.
- Requests from other sites are rejected, so another page open in the browser
  can't send messages.
- Answers are shown as they are written, with a button to stop them.
- When the assistant asks for approval, the chat shows what will be done and
  waits for a tap. It never approves on its own.
- Messages are rendered as sanitized text. HTML and scripts in an answer
  aren't executed.
- To record something, the assistant writes to the vault and submits the data
  through the ingestion API (0008). The chat has no other path to the
  database.
- The assistant keeps the conversation history. The Lifeboard server stores
  only the conversation's identifier, and devices keep a copy to read offline
  (0010).
- The code depends on a small chat interface of its own, so the assistant can
  be replaced.

This is a second exception to 0004, limited to the chat.

## Consequences

- When the assistant is down, the chat says so and the rest of Lifeboard
  keeps working.
- The conversation is separate from the ones in the messaging app, although
  the assistant's long-term memory is shared.
- Anyone using an unlocked device signed in as Guilherme can use the chat.
- Tailscale doesn't identify tagged devices, so they can't use it.
- Other programs on the machine could forge the identity headers by calling
  the application directly. They already run with access to the same files, so
  this isn't a new exposure.
- A security flaw in Lifeboard becomes more serious, because it could lead to
  the assistant and its tools.
- The assistant's API is off by default and has to be enabled when this is
  built.
