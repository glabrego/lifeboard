# 0038. Send with Command and Enter

- Status: Accepted
- Date: 2026-12-30

## Context

Enter sent the message on a computer and started a new line on anything with a touch
screen. An iPad with a keyboard counted as the second, so there was no way to send
without touching the screen, and the same key did different things on his devices.

## Decision

- Enter starts a new line and Command + Enter sends, on every device. Control + Enter
  sends too, for keyboards without Command.
- Each device can be changed in Aparelho, so that Enter sends and Shift + Enter starts
  a new line. Command + Enter still sends there.
- It is the same in conversations and in the capture (0032).
- In the list of commands, Enter still chooses the marked one. A command that is
  already whole is sent as any other message, which amends 0025.

## Rejected

- **Finding out whether there is a real keyboard.** The browser doesn't say it, and
  the kind of pointer, which was used until now, was wrong for the iPad.
- **One choice for all devices.** The habit depends on the keyboard, and the choice
  would need the server to change.

## Consequences

- On a computer, Enter no longer sends until he changes it there.
- On an iPhone with the choice on, the keyboard on the screen can't start a new line.
