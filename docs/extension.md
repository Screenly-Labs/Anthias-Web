# The kiosk extension

Optional. The player runs without it, and the development default is to run
without it so the fallback path stays honest. What it adds is the three things
a page is not allowed to do for itself.

## What it does

**Unblocks web assets.** A page cannot bypass `X-Frame-Options` or CSP
`frame-ancestors` on its own, so most sites render blank in an iframe. The
extension removes those response headers from framed requests, scoped by
`initiatorDomains` to the player's own origin.

**Supervises the page.** The player sends a heartbeat every few seconds. If it
stops for 45 seconds, the extension reloads the tab; if that doesn't restore
it, it recreates the window; if that fails, it calls
`chrome.runtime.restart()`, which restarts a managed kiosk session and is a
no-op elsewhere. Each step only runs when the previous one failed, and one
heartbeat resets the whole thing. Recovery events are stored so a restart loop
is visible rather than silent.

**Launches it.** On browser startup it opens the player fullscreen, reopens
the window if it is closed, and navigates back if the tab leaves the player's
origin. In a ChromeOS kiosk session the OS launches the player and the
extension detects that instead of opening a second window.

## Build and install

```bash
bun run build:extension
```

Then in Chrome: `chrome://extensions` → Developer mode → **Load unpacked** →
select the `extension/` directory. That's the whole setup: open the player in
a tab and the extension picks it up.

There is no URL to type. The content script is declared for all http(s) pages
but stays completely inert until a page posts the player's marker message to
itself, which only the player does. The first time it does, the extension
learns the origin, applies the framing rules to it, and remembers it for the
launcher. The options page shows what it found, and carries a manual override
under **Advanced** for the one case that needs it: a device where the
extension has to open the player before the player has ever run there.

For managed devices, pack a CRX and force-install it with
`ExtensionInstallForcelist`. See the per-platform docs.

## How the page and the extension talk

Through a content script and `window.postMessage`, not
`externally_connectable`. The page never learns an extension id, which means
the same build of the player works with the extension, without it, or with a
fork of it that someone self-hosts. It is also what makes discovery possible:
the extension finds the player by being spoken to.

The bridge only accepts messages whose source is the page's own window, so a
third-party site rendered inside a web asset cannot impersonate the player and
drive the extension.

## What it deliberately does not do

- No content injection into web assets, no scraping, no analytics.
- No access to the player's storage: it sees heartbeats, not the playlist.
- On a page that is not the player, the content script sends nothing, opens no
  port, and announces nothing. Being declared for all pages is what removes
  the configuration step; it is not a licence to touch them.

## Limitations worth knowing

- `initiatorDomains` matches a domain, not an origin plus path. On an origin
  shared with other projects, the header stripping applies to all of them.
- It cannot fix third-party cookie restrictions, sites that detect framing in
  JavaScript and refuse to run, or login flows that will not work in a frame.
- MV3 service workers get idled out. The heartbeat port keeps it alive while
  the player is healthy, and a one-minute alarm is the backstop for when it
  isn't, which is why the escalation ladder is measured in tens of seconds
  rather than seconds.
- A crashed renderer takes the page's own watchdog with it. That case is
  exactly what this extension is for, and it is the reason the in-page
  watchdog is not the whole story.
