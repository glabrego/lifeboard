# 0010. Read Lifeboard offline

- Status: Proposed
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

Lifeboard is an installable web app that can be read offline.

- With a connection, pages come from the server and a copy is kept on the
  device. When the server can't be reached within a few seconds, the copy is
  shown.
- The main screens are saved on every visit, even the ones that weren't
  opened, so they are available offline.
- An offline page says so and shows when its data was updated. Old data never
  looks current.
- Offline use is read-only. Actions that need the server are disabled, and
  nothing is queued to be sent later.
- Settings, the chat (0009) and anything with credentials are never saved on
  the device.
- The app asks the browser for persistent storage, and has a button to delete
  the copy from the device.
- Lifeboard is served from an origin of its own, not shared with other local
  services, so they can't read its copy.

## Consequences

- The dashboard opens without internet, without Tailscale and while the
  server is down, with the data from the last visit.
- A device that has never opened Lifeboard has nothing to show offline, and
  one that hasn't opened it for days shows data from that day.
- On iPhone, it needs to be added to the Home Screen to be reliable. The
  system can still delete the copy when storage runs low.
- Personal data is stored on each device, protected only by the device's own
  lock. Removing a device from Tailscale doesn't delete its copy.
- The Tailscale identity check happens on the server, so it doesn't apply to
  a copy already on the device.
- Saved pages can outlive a new version of the app, so the copy is versioned
  and replaced on update.
- Offline behavior needs its own tests, including on a real iPhone.
