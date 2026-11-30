# Hosting

The managed player is deployed only to Cloudflare Pages at
**https://web.anthias.io**. The app is built at `/` in development and production.

## Production setup

1. Create a Cloudflare Pages project using Direct Upload. Set its production
   branch to **`master`**, matching the repository and the workflow's
   `--branch master`. A different production branch would make uploads previews.
2. Set the repository variable **`CLOUDFLARE_PAGES_PROJECT`** to that project's
   exact name. There is no per-run target override.
3. Set repository secrets **`CLOUDFLARE_API_TOKEN`** (Cloudflare Pages: Edit
   permission for the account) and **`CLOUDFLARE_ACCOUNT_ID`**.
4. In that project's **Custom domains**, add **`web.anthias.io`**, complete the
   Cloudflare DNS association, and confirm that HTTPS is active. The workflow's
   environment URL documents this address; it does not provision the domain.
5. Protect `master` with required reviews and CI. Protect the GitHub environment
   **`cloudflare-production`** and restrict it to `master`.

`.github/workflows/deploy-cloudflare.yml` tests and builds the app, then uses
Wrangler to upload `dist/`. Before uploading it checks the Pages API to ensure
the project has production branch `master` and domain `web.anthias.io`. It runs
on pushes to `master` and can be dispatched manually from `master`; other refs cannot publish. CI remains separate in
`ci.yml`. Disable any automatic builds connected directly to the Pages project
so this workflow is the only publisher.

The optional **`SENTRY_AUTH_TOKEN`** repository secret enables source-map upload
during this workflow's build. With no token, upload is skipped. Maps are removed
before publication. The existing analytics integration is bundled in this same
production build; see the README for its configuration and privacy controls.

## Routes, headers and caching

`public/_redirects` keeps the Cloudflare Pages rule `/* /index.html 200`,
returning the app shell with a 200 for client routes such as `/manage/settings`
and `/reset`. Existing static assets take precedence. The build does not
generate a `404.html` copy.

`public/_headers` is copied to `dist/_headers` and applied by Pages to static
responses, including the SPA shell. Its CSP follows web-screens spec §14.2,
including **`frame-ancestors 'none'`** as an HTTP directive, `nosniff`,
`no-referrer`, and a Permissions Policy disabling camera, microphone and
geolocation. The meta CSP stays in `index.html` as well. Neither policy loads
third-party scripts. The connect policy explicitly names the relay, GA
Measurement Protocol endpoint and Sentry ingest host; the `https:` allowance also covers operator HLS streams.
No COOP or COEP headers are required.

The service worker and manifest must revalidate (`Cache-Control: no-cache`).
Content-hashed files under `/assets/` are immutable. The service worker keeps
the app shell available offline and checks for updates on subsequent visits.

See Cloudflare's [SPA routing documentation](https://developers.cloudflare.com/pages/configuration/serving-pages/)
and [header configuration](https://developers.cloudflare.com/pages/configuration/headers/).

Storage is per origin. Moving an existing screen to `web.anthias.io` starts it
empty; take a backup from System info first and restore it on the new origin.
