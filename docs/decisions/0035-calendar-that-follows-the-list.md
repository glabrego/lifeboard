# 0035. Fold the month into a week that follows the list of days

- Status: Accepted
- Date: 2026-12-29

## Context

The calendar (0034) showed a month, and below it the events of one day. On a phone the month
takes half of the screen, a busy day didn't fit in the other half, and going to the next day
meant going back up to tap it.

He asked for a month that folds into a week as he scrolls, an endless list, and a week that
goes along with it. A picture doesn't show movement, so he tried a prototype with his own
events on his iPhone before any of this was written, and approved it.

## Decision

What he approved:

- **The list has every day, one after the other**, also the free ones, in one line each. This
  takes the place of the list of a single day of 0034.
- **The month folds into one week as the list goes up**, with the same colors, and stays at the
  top. The mark follows the day at the top of the list, and the week changes with it.
- **A tap on a day takes the list to it.**
- **Going back up doesn't open the month**, because above today is yesterday and not the top of
  a page. The name of the month opens and closes it, and so does pulling it. "Hoje" goes to
  today with the month open.
- **Sideways turns it**: a month when it is open, and a week when it is folded. The arrows do
  the same.
- **The month always has six weeks**, so that it has the same height in all of them.
- **On a tablet lying down the list is beside the month**, which doesn't fold.
- **The list ends where Lifeboard reads from Google**, a year ago and 180 days ahead.

Technical choices of ours:

- The month folds by the same px that the list goes up. The edge of one stays on the other, and
  the day at the top is the same before, during and after it. A tap or a pull folds it and
  scrolls the list by as much.
- All the days are in the page, and none is taken away. The days around the chosen one are drawn
  first, because drawing about 2,500 events at once delayed the tap that opens the tab. The
  others come right after, a few at a time and never while the list moves.
- The place in the list is a day and how much of it has gone up, not a position of the page.
  It survives news from Google, a notice that appears, another size of the window, and the way
  back from an event.
- The notices of the page are in the header that stays in sight. Above a list that opens in the
  middle, nobody would see them.
- The way to the settings isn't on this screen on a phone, for lack of room in the header. It is
  on the others, and in the notice that says that the calendar isn't updating.
- The box of the notices of a capture looks for its place with CSS anchors only while it has
  something in it. WebKit looked for them again at every change of any screen, and that alone
  took a few frames each time that the marked day changed.

Rejected:

- **Opening the month when he scrolls up.** It would open each time
  that he looks at yesterday.
- **Removing the days that are far from the screen.** The page would weigh less, but on an iPhone
  adding days above stops a list that is still moving. It was smooth without it.
- **An endless list, without limits.** Days that weren't read would look free.

## Consequences

- With a few years of events in the page this would have to change. Today it has a year and a half.
- The movement can only be judged on his iPhone. The tests check the place of everything, in
  Chromium and WebKit, but not how smooth it is.
