# 0042. Show reviews in the log, and photos as they were taken

- Status: Accepted
- Date: 2027-01-02

## Context

A review of a movie, a series, a book, an album or a game is written in the vault as a card
of its own, `[!review]`. Lifeboard didn't know it, so its Markdown showed raw under the line.

The cards with photos have a copy made for Obsidian: a square, with the photo in the middle
and its blurred colors at the sides. In the app that repeats the frame that the card already has.

## Decision

- `review` is one more `kind` of card (0014). It has two fields of its own: `about`, which is
  what was reviewed in his words ("Filme"), and `rating`, which is `disliked`, `decent`,
  `liked` or `loved`. The words of the scale belong to each screen.
- The rating comes from the position of the choice in bold in the list of four. With another
  number of choices, or none in bold, there is no rating: a wrong one is worse than none.
- The cover appears twice in the note, because Obsidian also draws it behind the card. It is
  sent once.
- The image of a photo is the original linked under it. The square copy is used when the
  links don't match the photos one by one, or when the original can't be read.
- Nothing in the vault changes.

## Alternatives

- **Draw the colored card of Obsidian in the app too.** He saw both and preferred the one that
  looks like the rest of Lifeboard.
- **Send the scale with the card.** It would allow any scale, but each screen would have to
  draw a number of choices that it doesn't know, and he uses only this one.

## Consequences

- An app that doesn't know `review` shows it as a place: the title, the cover and the text,
  without the rating.
- All the days are read again once, and the devices download the photos again.
- A very tall photo is cut by the screen, which opens it whole.
