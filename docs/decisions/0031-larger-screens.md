# 0031. Use the width of larger screens, and change the tabs

- Status: Accepted
- Date: 2026-12-28

## Context

Lifeboard was made for a phone. On a tablet or a computer it was the same column in the
middle of an empty screen, with the tabs far below, and going from one conversation to
another meant going back to the list each time.

The bar had five tabs, which is as many as fit on a phone (0018). Two of them, coffees and
workouts, are lists that he opens from time to time, and the charts of the home already
lead to them. A button to write something down from any screen needs a place in the bar.

## Decision

What he approved:

- **The bar has Início, Tarefas and Conversas, and a button, Capturar.** The button opens a
  sheet over the screen, so it isn't a tab and never stays marked.
- **Coffees and workouts leave the bar.** They keep their screens and addresses. The charts
  of the home have a link to them at the end, "Ver todos os cafés" and "Ver todos os treinos".
  Início stays marked while he is there, and each screen has its way back.
- **On a larger screen the bar is a column on the left**, with Capturar at the top.
- **The conversations are beside their list.** Each side scrolls by itself.
- **The charts of the home are beside the log**, not after it.

Technical choices of ours:

| From this width | What changes |
| --- | --- |
| 744 px, an iPad mini standing up | The bar goes to the left, and the conversations have two columns |
| 1000 px, a tablet lying down | The charts go beside the log |

- Between the two limits the charts stay below the log. Beside it, their numbers would be
  about half the size, and the log would have lines of a few words.
- Text is never wider than 46rem, on any screen. The home goes up to 72rem, with both
  columns. The rest stays at the left, near the bar, so a title doesn't move from one
  screen to another.
- **An iPhone lying down is wider than 744 px, and gets the same layout.** There the bar is
  tighter, so that nothing in it is lost in 390 px of height. With the keyboard open, the
  name of the conversation leaves its place to the messages.
- The list is the same screen of the phone, placed at the left. Choosing another
  conversation keeps the list as it is, with its scroll and the focus, and nothing is
  animated, because most of the screen doesn't change.
- Crossing the limit, by turning the tablet or changing the size of a window, only adds or
  takes away the list. What stays on the screen isn't made again: what he is writing, the
  focus and a recording go on.
- The magnifier and Aparelho go to the top of the list, because an open conversation has no
  place for them.
- A conversation that was deleted, or whose time is over, says so. Before that, Lifeboard
  asks the server once, because one that was made on another device may not have arrived.

Rejected:

- **A sixth item in the bar.** Each one would be narrower than its name.
- **A menu "Mais" for coffees and workouts.** It hides them behind one more tap, in a place
  that says nothing about what is there. The charts are about the same subject.
- **The tabs at the bottom on every screen.** On a tablet it takes height from the
  conversation, and leaves the sides empty.
- **Deciding by the kind of device.** A tablet can show two applications side by side, and a
  window can have any size. Only the space counts.
- **Opening the latest conversation by itself in the empty side.** It would mark as read
  something that he didn't choose to see.

## Consequences

- Coffees and workouts are one tap further away, and need the home to be scrolled on a phone.
  The part of movement stays there, with its link, also when there is no workout to draw.
- The limit of 744 px is written twice, in `app.css` and in `lib/wide.ts`, because CSS can't
  share it with the code. If only one changes, the list and the space for it don't match.
- With a conversation open on a larger screen, the whole list is also drawn, and follows
  every change.
- If the server doesn't answer, a conversation that hasn't arrived on this device is also
  said not to exist, below the notice that there is no connection.
- Tests check the sizes, but the camera of an iPhone lying down is made up, and only in one
  of the browsers. The real keyboards of a tablet aren't tested.
