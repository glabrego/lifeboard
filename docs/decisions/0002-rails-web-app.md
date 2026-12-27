# 0002. Build Lifeboard as a Rails web app

- Status: Accepted, amended by [0011](0011-data-on-the-device.md)
- Date: 2026-12-27

## Context

The goal is a dashboard of Guilherme's life that opens in any browser. The
first idea considered was a static page in HTML and JavaScript, keeping
credentials and state in the browser's local storage. It has four problems:

- local storage isn't shared, so each browser would need its own setup;
- many APIs refuse direct calls from a browser (CORS);
- some OAuth flows, such as Strava's, need a secret that must stay on a
  server;
- any script running on the page's origin can read local storage, which makes
  it a poor place for credentials.

## Decision

Lifeboard is a web application written in Ruby on Rails. The server fetches
and stores the data, and browsers only receive pages.

## Consequences

- Every device sees the same state, with nothing to set up on each one.
- Credentials never reach the browser.
- There is a server to run, update and back up. When it is down, Lifeboard is
  down.
