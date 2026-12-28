# 0026. Photos and files in the conversations

- Status: Proposed
- Date: 2026-12-28

## Context

The conversations (0023) have only text. He sends photos of the camera to the
assistant, and they go to his notes and his blog, so the assistant needs the file as
it left the camera, with its metadata. The phone needs something much lighter, also
offline (0010).

A photo has about 5 MB and a video can have 100 MB. The disk is shared with
everything else on the machine. A file can also be made by someone else, so opening
one can't be a way into Lifeboard, which reaches the assistant and its tools.

## Decision

- **The original is kept as it came, for 30 days after it was sent. A photo also has a
  small copy, which stays.** What matters goes to the vault, and is kept there. The rule
  is the same for both sides, and for videos and other files. These have no small copy,
  so after 30 days only the name stays.
- One table, `attachments`, with a row for each file. A file is sent by itself, before
  the message, with a key made by who sends it, so that trying again doesn't store it
  twice. The message then says which files it has, and in which order.
- The files are in `files`, in the data folder (0006), readable only by the user that
  runs Lifeboard. The small copies aren't with the images of the log, which are deleted
  when no note uses them.
- The body of the request is the file. It is written in pieces, under another name until
  it is complete. The limit is 100 MB, counted while it is written, and at least 2 GB
  have to be left on the disk.
- **The content says what a file is**, not its name or what the device declared. The name
  only helps with what has no mark of its own, such as text.
- ImageMagick is told the format, among seven formats of photos, so it never guesses one
  that can do more than draw. Memory and processor time are limited, and one photo is
  converted at a time. What can't be converted is kept as a file.
- An original is sent only to the owner. Images, video, audio and PDF open in the
  browser. Everything else is downloaded, including HTML and SVG, and nothing in a file
  can run or load anything. The small copies are like the images of the log.
- A job deletes the originals after their time, what wasn't sent in a day, and what is on
  the disk without a row. It runs every hour, because the machine can be asleep at any
  fixed time.
- The plugin gives the assistant the original, byte by byte. A file that can't be opened
  becomes a note in the message, and the rest goes on.
- The assistant sends the text first, and then each file as its own message. A file
  without text that comes up to a minute after a message that he hasn't read is quiet
  (0024), so the notification has the text and not only "Foto". A file alone notifies.
- Photos without text that come up to a minute after others go to the same message, up to
  ten, so that he can open and save them together. If he has already seen the first ones,
  the others don't notify.

| Field of `attachments` | Example |
| --- | --- |
| `message_id`, `position` | `412`, `1`, both empty until it is sent |
| `device_key` | a UUID, which is also the name of the original on the disk |
| `kind`, `content_type` | `photo`, `image/jpeg` |
| `name`, `bytes` | `IMG_1301.jpeg`, `6200000` |
| `digest`, `width`, `height` | the small copy: its name on the disk, `960`, `1280` |
| `original_deleted_at` | empty while there is an original |

Rejected:

- **Active Storage.** Three more tables and its own addresses, for one folder on one
  machine.
- **Files inside the database.** Every backup would have all of them, and each one would
  be read whole into memory.
- **The usual form with many parts.** The file would be written twice, and a failure in
  one would lose all.
- **Reducing the photo on the phone.** It loses the metadata and the quality that the
  notes and the blog need.
- **Keeping the originals.** Ten photos a day are about 18 GB a year.

## Consequences

- **The daily backup (0021) has only the database.** If the disk fails, the small copies
  and the originals of the conversations are lost, and can't be made again from the
  vault. After restoring, the messages have their text and the names of the files, but
  the photos don't open. What the assistant already saved in the vault isn't affected.
- After 30 days, a video or a document that he didn't keep somewhere else is gone.
- During an upload the file is on the disk twice, because the web server keeps the body
  of a request before the application sees it. Above 200 MB it refuses at once.
- Hermes keeps its own copy of what he sends for about a day. A photo that should stay
  has to be saved to the vault by then, or be read again from Lifeboard.
- Files that together have more than 128 MB in one message pass the limit of Hermes. The
  ones that don't fit become a note.
- The names of files aren't written to the log, but the notification of a file without
  text shows its name.
- A photo that needs more than 1 GB of memory to open has no small copy, and is only a
  file. HEIC and PNG get there at about 65 megapixels, more than an iPhone makes.
