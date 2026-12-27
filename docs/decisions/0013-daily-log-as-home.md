# 0013. Make the daily log the home screen

- Status: Accepted
- Date: 2026-12-27

## Context

The first home screen was a panel of numbers, starting with coffee. What
Guilherme wants to see when he opens Lifeboard is his day, as he writes it in
the "Log" section of the daily note. Charts are useful, but come second.

The log has maps and photos, and 0010 requires everything to be readable
offline.

## Decision

- The home screen shows the log of today, exactly as in the note and in the
  same order. Charts come in a second section, below it.
- Every other day has its own address and is one tap away, or can be chosen
  by date. Days without a log are skipped.
- Only the "Log" section is read. The rest of the daily note stays in the vault.
- Maps and photos are part of the copy on each device. Rails makes smaller
  copies in WebP, and only of images that appear in the log.
- The text comes first. Images are downloaded after it, latest days first,
  and continue from where they stopped.
- An image's address comes from its content, so a copy on the device is never
  out of date.

## Consequences

- Early in the day the timeline is short, and the charts are right below it.
- The first copy on a device is mostly images, a few tens of kilobytes each.
- ImageMagick becomes a requirement of the server.
- The smaller copies can always be made again, so they don't need a backup.
