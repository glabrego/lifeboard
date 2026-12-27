# 0011. Keep rendered pages as the offline copy

- Status: Proposed
- Date: 2026-12-27

## Context

0010 requires every screen to be readable offline. There are two ways to do
it. Devices can keep the data and build the screens themselves, which means
writing each screen in JavaScript as well as in Rails. Or they can keep the
pages as Rails rendered them.

## Decision

Devices keep whole rendered pages.

- The server lists every page with a digest that changes when its data or the
  application's code changes, and every asset the pages use.
- The device downloads the pages whose digest changed, one at a time, and
  resumes where it stopped if interrupted.
- A service worker tries the server first and shows the copy when there is no
  answer in four seconds.
- Filters and periods work on what is already in the page.
- Each version of a page has one address. Screens that depend on parameters in
  the address aren't used.

## Consequences

- Each screen is written once, in Rails, with little JavaScript.
- A list has to include everything it can show, so very long ones will need to
  be split into pages by year or by subject.
- Any release downloads all pages again, because the code is part of the
  digest. With text this is small. Images will need digests of their own, so
  they aren't downloaded again.
- Search across everything would need an index built for the device.
