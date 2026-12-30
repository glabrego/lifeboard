# 0025. Offer the commands of the assistant while he types

- Status: Accepted, amended by [0038](0038-command-enter-sends.md)
- Date: 2026-12-28

## Context

A message that starts with `/` already reaches the assistant as a command (0023),
but only when its name is known by heart. There are about 60 commands and as many
skills, he creates skills often, and an update of the assistant can add or remove
commands. Discord lists them while he types, and Lifeboard should too.

## Decision

- The list comes from the assistant. The plugin reads its registry and sends the
  whole list to Lifeboard: its own commands, the ones of its plugins, bundles of
  skills, and skills. A list written in Lifeboard would be wrong after the next update.
- It is sent when the plugin connects and connects again. While running, the plugin
  looks at it every three minutes and sends it only if it changed. The assistant has
  no event for a new skill.
- Only what works when sent from Lifeboard is offered. Commands of the terminal are
  left out, and also `/start`, which does nothing, and `/topic`, which is only for
  Telegram. Names aren't cut at 32 characters as on Discord, because the assistant
  wouldn't find them.
- `commands` and `command_aliases` are tables, copied to the devices like everything
  else (0011), so the list opens at once and offline. Asking the server at each letter
  would be slow away from home, and a field of every update would send everything
  again each time.
- A new list changes only the records that are different, so devices don't download
  the others again. For the same reason there is no position: a new skill would move
  all the ones after it. Commands come first, then skills, each in alphabetical order.
- The list opens while the cursor is in a first word that starts with `/`. Names that
  start with what was typed come first, then names that contain it, then other names
  of the same command. A command has one row, whatever its other names.
- Choosing writes the name in the field and doesn't send it. Some commands, such as
  `/restart`, have to stay a step of their own.
- With a real keyboard, Enter chooses, unless what was typed is already the marked
  command. Then it sends, as before. On a phone it starts a new line, as before.
- The field is announced as a list to choose from only while the list is open. The
  rest of the time it is a message field.

## Consequences

- If the list can't be read or sent, the failure is logged once and the conversations
  go on. Devices keep the last list, which can then offer something that no longer
  exists, and the assistant answers that it doesn't know it.
- A new skill takes up to three minutes to show up. A new description of an old skill
  waits until the assistant reads its skills again.
- The registry has no public function for this, so the plugin uses private ones, all
  in `available_commands`. An update can break it, and `test_adapter.py` compares the
  list with the real registry.
- Shortcuts written by hand in the settings of the assistant (`quick_commands`) work,
  but aren't in the list. Discord doesn't offer them either.
- The names and descriptions of the skills are now on each device, and can be read by
  whoever can read the rest.
- The shape of the data changed, so devices download their copy again once.
