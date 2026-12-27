# 0010. Read Lifeboard offline

- Status: Accepted, amended by [0011](0011-data-on-the-device.md)
- Date: 2026-12-27

## Context

Lifeboard is opened mostly on a phone, which can be without internet. Pages
come from a server on a private network (0002, 0003), so losing the internet,
Tailscale or the server itself has the same effect: nothing opens.

Browsers can keep pages on the device with a service worker, which requires
HTTPS. Tailscale Serve already provides it. Safari deletes this storage after
seven days of use without interaction with the site, but exempts web apps
added to the Home Screen.

## Decision

Lifeboard is an installable web app, and everything it shows can be read
offline. No screen or subject is left out.

- With a connection, pages come from the server and a copy is kept on the
  device. When the server can't be reached within a few seconds, the copy is
  shown.
- The copy covers every screen with its full history, including images, the
  chat history (0009) and the settings page, whether or not they were opened
  before. After the first full copy, only what changed is downloaded.
- Offline support is part of finishing a screen. Filters and periods work from
  the data on the device, without asking the server.
- An offline page says so and shows when its data was updated. Old data never
  looks current.
- Offline use is read-only. Actions that need the server are disabled, and
  nothing is queued to be sent later.
- Credentials aren't part of the copy because the server never sends a saved
  one to the browser, online or offline. The settings page only shows whether
  each one is set.
- The app asks the browser for persistent storage, and has a button to delete
  the copy from the device.
- Lifeboard is served from an origin of its own, not shared with other local
  services, so they can't read its copy.

## Consequences

- Lifeboard opens without internet, without Tailscale and while the server is
  down, with the data from the last completed update.
- The copy is updated while Lifeboard is open. iPhones don't let a web app
  refresh it in the background on a schedule.
- Every screen costs more to build, because it has to work without the server.
- The first copy takes longer, and closing the app before it ends leaves it
  incomplete. Lifeboard shows the progress and resumes on the next visit.
- A device that has never opened Lifeboard has nothing to show offline, and
  one that hasn't opened it for days shows data from that day.
- On iPhone, it needs to be added to the Home Screen to be reliable. The
  system can still delete the copy when storage runs low.
- All of the personal data in Lifeboard, including health records and chat
  history, is stored on each device, protected only by the device's own lock.
  Removing a device from Tailscale doesn't delete its copy.
- The Tailscale identity check happens on the server, so it doesn't apply to
  a copy already on the device.
- Saved pages can outlive a new version of the app, so the copy is versioned
  and replaced on update.
- Offline behavior needs its own tests, including on a real iPhone.
