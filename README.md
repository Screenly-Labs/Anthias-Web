# Anthias Web

A digital signage player that runs entirely in the browser. No server, no
REST API, no native runtime: the playlist, the media files, the settings and
the scheduler all live in the page and its origin storage.

It is a browser reimplementation of [Anthias](https://github.com/Screenly/Anthias),
keeping its data model, scheduling semantics and visual design. Chromium only,
with ChromeOS kiosk as the primary deployment target.

## What it does

- Plays images, video (H.264, VP9, AV1), HLS streams and web pages.
- Schedules them the way Anthias does: date ranges, play days, time windows,
  overnight windows, shuffle, per-asset duration.
- Installs signage apps from [signage-apps.com](https://signage-apps.com),
  with the manifest-driven config form and reconfiguration from the edit
  dialog.
- Keeps everything offline: media in origin-private storage, the app shell in
  a service worker cache.
- Recovers on its own: stalled assets restart, an asset that fails three
  times in a row is taken out of rotation, and a hung main thread reloads the
  page.
- Backs up and restores as a single zip, which is also how a library moves
  between origins.

Routes: `#/` plays, `#/manage` manages. Reach the management UI with Ctrl+M,
Escape, or five taps in the top-right corner.

## Development

```bash
bun install
bun run dev
```

```bash
bun test            # data layer, scheduler, format helpers, DOM stage tests
bun run typecheck   # app and extension
bun run build
bun run build:extension
```

Tests run under happy-dom (registered in `test/happydom.ts`, wired up through
`bunfig.toml`), so the stage and renderers can be exercised without a browser.

The dev server runs at the project-site base path (`/Anthias-Web/`) so subpath
bugs show up locally rather than after a deploy. Build for a custom domain
with `VITE_BASE=/ bun run build`.

## Design system

The SCSS and Tailwind tokens under `src/styles/vendor/` are copied from
Anthias and should not be edited by hand. Resync them with:

```bash
ANTHIAS_REPO=../Anthias bun run sync-design
```

Without `ANTHIAS_REPO` the script shallow-clones upstream at `ANTHIAS_REF`
(default `master`) and records the resolved commit in
`src/styles/vendor/ANTHIAS_REF`. Additions of our own live in
`src/styles/app.scss`.

## Hosting

Any static host over HTTPS. GitHub Pages is wired up in
`.github/workflows/deploy.yml`; keep the repository's Pages source set to
"GitHub Actions", since a branch source would run the artifact through Jekyll.

Routes live behind a `#`, because a static host cannot rewrite
`…/manage/settings` to `index.html`. The build emits a `404.html` that
forwards a path URL into the matching hash route, so a mistyped or
outdated link still lands in the app rather than on the host's own error
page; the service worker does the same once it is installed.

Two constraints worth knowing before choosing an origin:

- The player needs a secure context. On a plain `http://` LAN address it does
  not degrade, it fails to start. If a certificate is genuinely out of reach,
  [docs/secure-context.md](docs/secure-context.md) covers the Chrome policy
  and flag that work around it, and what they cost.
- Storage is per origin, so moving the player to a different address starts
  every deployed screen empty. Take a backup first.

## Documentation

- [docs/parity.md](docs/parity.md) — what works, what differs, what is dropped
- [docs/extension.md](docs/extension.md) — the optional kiosk extension
- [docs/autoplay.md](docs/autoplay.md) — getting sound out of a browser
- [docs/secure-context.md](docs/secure-context.md) — why HTTPS, and the
  workaround when there is none
- [docs/deploy-chromeos.md](docs/deploy-chromeos.md) — the primary target
- [docs/deploy-linux.md](docs/deploy-linux.md) — cage or X, systemd
- [docs/deploy-windows.md](docs/deploy-windows.md) — autologin, Assigned Access
- [docs/deploy-macos.md](docs/deploy-macos.md) — works, but pick another OS