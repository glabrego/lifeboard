# 0018. Search on the device, from every screen

- Status: Accepted
- Date: 2026-12-27

## Context

The log has thousands of entries, and finding one meant knowing its date.
Everything is already on each device (0011) and has to work offline (0010).
The tab bar has five items, which is as many as fit on a phone.

## Decision

- Search runs on the device, over the data that is already in memory. The
  server isn't asked, and nothing about a search is sent or saved.
- A magnifier at the top of every screen opens it. The tab bar stays as it is.
- It covers the log and the tasks. It looks at the text as it is shown, without
  Markdown, including cards, tags, descriptions and the name of the project.
- Accents, case and the order of the words don't matter. All the words have to
  match, also in the middle of others. There is no ranking or tolerance for
  typos: open tasks come first, and then everything from the latest to the
  oldest.
- Every type becomes the same small shape before it is searched, so a new one
  doesn't change the search or its screen.
- The text without accents is prepared when the search is opened, and again only
  when the data changes. Opening Lifeboard doesn't wait for it.
- Opening the search isn't animated. An iPhone only shows the keyboard for a
  field focused while it handles the tap, and an animation changes the screen
  after that.

## Consequences

- There is no index to keep. Each letter typed goes through all the text, which
  takes less than a millisecond with ten years of log. Drawing the results takes
  most of the time, so they are shown in parts.
- Going back from a result keeps the search as it was, but closing Lifeboard
  forgets it.
- Results are only as recent as the copy on the device.
- Coffees and workouts are found through their entries in the log, not through
  their own pages.
- Tests can check that the field has the focus in time, but only a real iPhone
  shows whether the keyboard opens.
