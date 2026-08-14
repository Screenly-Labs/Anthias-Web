# Hosting

Any static host over HTTPS will serve this. What separates them, for a
signage player specifically:

- **A real SPA rewrite.** Routes are paths, so `…/manage/settings` has to
  return the app. A host that can rewrite serves it with a 200; GitHub
  Pages cannot, so the build copies the app to `404.html` and the same
  link arrives with a 404 status.
- **Control over `sw.js` caching.** The service worker decides when a
  device picks up a new build. If a CDN serves a stale worker, screens
  stay on the old build until the cache expires, and nobody is standing
  next to them to reload.
- **A root domain.** `VITE_BASE` defaults to the `/Anthias-Web/` subpath
  a GitHub Pages project site needs. Everywhere else it is `/`.

GitHub Pages is what `.github/workflows/deploy.yml` publishes to on every
push. The three workflows below are manual only: their `on:` block has no
`push` trigger, so nothing runs until you dispatch it from the Actions
tab, or add the trigger yourself. Run exactly one of them on push, or two
deployments will disagree about which build a device sees.

`public/_redirects` and `public/_headers` carry the rewrite and the cache
rules for Cloudflare Pages and Netlify. `vercel.json` carries the same
for Vercel. GitHub Pages ignores all of them.

## Cloudflare Pages

The best fit: unmetered bandwidth, a genuine 200 on deep links, and
per-path cache headers.

1. Create a Pages project (Direct Upload; the workflow builds).
2. Repository secrets: `CLOUDFLARE_API_TOKEN` (needs the *Cloudflare
   Pages: Edit* permission) and `CLOUDFLARE_ACCOUNT_ID`.
3. Actions → *Deploy (Cloudflare Pages)* → Run workflow, giving the
   project name.

## Netlify

Same rewrite and header story, with per-branch preview URLs.

1. Create a site.
2. Repository secrets: `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID`.
3. Actions → *Deploy (Netlify)* → Run workflow. Leave *production*
   unticked for a preview URL, tick it to publish.

`netlify.toml` also lets Netlify build the site itself if you would
rather connect the repository directly than run the workflow.

## Vercel

Equivalent capability. The free tier is non-commercial, which is worth
checking before a fleet of office screens depends on it.

1. Create a project (no framework preset; `vercel.json` sets the build).
2. Repository secrets: `VERCEL_TOKEN`, `VERCEL_ORG_ID`,
   `VERCEL_PROJECT_ID`.
3. Actions → *Deploy (Vercel)* → Run workflow.

## Self-hosted

For screens on a LAN with no internet, serve the built `dist/` from
nginx or Caddy. This is also the honest fix for
[secure-context.md](secure-context.md): a certificate beats an
insecure-origin exception.

```nginx
server {
  listen 443 ssl;
  server_name signage.example.com;
  root /var/www/anthias-web;

  # Every path is a route.
  location / {
    try_files $uri /index.html;
  }

  # The worker gates which build a device runs, so it must revalidate.
  location = /sw.js {
    add_header Cache-Control "no-cache";
  }

  location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
  }
}
```

Caddy does the same in four lines, and gets the certificate itself:

```caddy
signage.example.com {
  root * /var/www/anthias-web
  try_files {path} /index.html
  file_server
}
```

Build with `VITE_BASE=/ bun run build` unless the app lives under a
subpath, in which case set `VITE_BASE` to that subpath.

## Moving between hosts

Storage is per origin. Moving a screen to a different address starts it
empty: no assets, no settings, no playlist. Take a backup from System
info first and restore it on the new origin, which rewrites media paths
to wherever it is running.
