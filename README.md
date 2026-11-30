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

Routes: `/` plays, `/manage` manages. Reach the management UI with Ctrl+M,
Escape, or five taps in the top-right corner; the splash names both when
nothing is scheduled.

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

Other hosts, with manual-only workflows for Cloudflare Pages, Netlify and
Vercel, are covered in [docs/hosting.md](docs/hosting.md).

Routes are real paths, which a static host cannot rewrite to
`index.html`. The build copies the app to `404.html`, which is what
GitHub Pages serves for a path it cannot find, so a deep link renders the
page it names. The response carries a 404 status on that first cold
visit; once the service worker is installed it answers navigations from
the precached shell with a 200. A host with rewrite rules (nginx
`try_files`, Netlify) makes the 404.html copy redundant.

Two constraints worth knowing before choosing an origin:

- The player needs a secure context. On a plain `http://` LAN address it does
  not degrade, it fails to start. If a certificate is genuinely out of reach,
  [docs/secure-context.md](docs/secure-context.md) covers the Chrome policy
  and flag that work around it, and what they cost.
- Storage is per origin, so moving the player to a different address starts
  every deployed screen empty. Take a backup first.

## Run with Docker

```bash
docker run -d --name anthias-web -p 8080:8080 ghcr.io/screenly-labs/anthias-web:latest
```

Then open `http://localhost:8080`. The image is Chainguard's distroless
nginx, running as non-root on port 8080, serving the production build
from the root of the origin. It is published for `linux/amd64` and
`linux/arm64`: `:latest` and `:<version>` from release tags, `:edge`
from `master`. Images are signed with cosign (keyless) and carry SBOM
and provenance attestations:

```bash
cosign verify ghcr.io/screenly-labs/anthias-web:latest \
  --certificate-identity-regexp '^https://github.com/Screenly-Labs/Anthias-Web/' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify oci://ghcr.io/screenly-labs/anthias-web:latest \
  --owner Screenly-Labs
```

The player needs a secure context (see above), so the container works as
is only on `localhost`. Anywhere else, put it behind something that
terminates TLS. The image does not do TLS itself. With
[Caddy](https://caddyserver.com), which fetches the certificate on its
own:

```caddy
signage.example.com {
	reverse_proxy localhost:8080
}
```

nginx inside the container sends the same headers as the hosted build:
its config is generated from `public/_headers` and `public/_redirects`
at build time (`docker/nginx-conf.ts`), so the CSP and cache rules only
need changing there. A proxy in front should pass them through
unchanged.

To build it yourself:

```bash
docker build -t anthias-web .
```

Build arguments: `VITE_SENTRY_DSN`, `VITE_ANALYTICS_MEASURE_ID`,
`VITE_ANALYTICS_API_SECRET`, `VITE_ANALYTICS_OPT_OUT` and
`VITE_RELAY_URL` default to the production build's values; pass an empty
`--build-arg VITE_SENTRY_DSN=` to turn error reporting off. A relay on
another host also has to be added to `connect-src` in `public/_headers`.

## Analytics

Like [Anthias](https://github.com/Screenly/Anthias), each player sends one
anonymous `device_active` event a day to Google Analytics, into the same GA4
property, with `platform: anthias-web` to tell the two apart. It goes out as
a single POST to the GA4 Measurement Protocol; no Google script is loaded.

What it contains:

- a random 15-character id kept in this origin's `localStorage`
  (`anthias-web.device_id`), not derived from anything about the device;
- the build's version, branch and short commit;
- the browser's OS family (`chromeos`, `windows`, `linux`, …), the screen
  size, whether the page is served over HTTPS, and whether audio is muted;
- the number of enabled assets, in total and by type (image, video, web
  page).

Never asset names, URLs or titles, the player name, the PIN or anything else
from the playlist.

To opt out, turn on **Opt out of analytics** in Settings. To ship a build
with the opt-out on by default, build with `VITE_ANALYTICS_OPT_OUT=true`.
Nothing is sent from `bun run dev` or `bun test`, only from a production
build. To check a deployment in GA's DebugView, build with
`VITE_ANALYTICS_DEBUG=true` (and only for that check). A fork can point at its
own property with `VITE_ANALYTICS_MEASURE_ID` and `VITE_ANALYTICS_API_SECRET`.

## Documentation

- [docs/hosting.md](docs/hosting.md) — where to deploy it, and what each host costs you
- [docs/parity.md](docs/parity.md) — what works, what differs, what is dropped
- [docs/extension.md](docs/extension.md) — the optional kiosk extension
- [docs/autoplay.md](docs/autoplay.md) — getting sound out of a browser
- [docs/secure-context.md](docs/secure-context.md) — why HTTPS, and the
  workaround when there is none
- [docs/deploy-chromeos.md](docs/deploy-chromeos.md) — the primary target
- [docs/deploy-linux.md](docs/deploy-linux.md) — cage or X, systemd
- [docs/deploy-windows.md](docs/deploy-windows.md) — autologin, Assigned Access
- [docs/deploy-macos.md](docs/deploy-macos.md) — works, but pick another OS

## Error monitoring

Production builds report JavaScript and React errors to Sentry (`screenly-labs/anthias-web`).
Reports contain standard error types, application bundle stack locations, the package's
calver release and the Vite build mode. Error messages and non-bundle URLs are removed,
including all query strings and fragments. All breadcrumbs (including operator-host
fetch/XHR), request metadata, user data and extra context are dropped before sending
or queuing. We do not collect screen content, media, Session Replay, screenshots,
canvas, logs, sessions or performance traces. Sentry's ingest service still receives
ordinary connection metadata such as the source IP; `sendDefaultPii` is disabled.

Sentry does not initialise in the dev server or `bun test`. Set `VITE_SENTRY_DSN=`
when building to disable it, or set a different DSN to use your own project. Without
an override, production builds use the Anthias Web project's public DSN. Offline
screens queue up to 30 already-sanitised reports in IndexedDB and retry when online.

Add the **`SENTRY_AUTH_TOKEN` repository secret** to enable source map uploads in
all four deploy workflows. Use a token authorised for `screenly-labs/anthias-web`;
it is used only at build time, never exposed as a `VITE_` variable. Without it,
builds skip uploading and generate no source maps. With it, hidden maps upload
through `@sentry/vite-plugin` and are deleted before publishing `dist`.

The bundled SDK needs no external scripts or JavaScript eval. With the web-screens
spec's meta CSP, keep `script-src 'self'` (plus `wasm-unsafe-eval` for the protocol)
and allow `https://*.ingest.us.sentry.io` in `connect-src`; the spec's current
`https:` allowance already covers it. A custom DSN needs its own ingest host allowed.
