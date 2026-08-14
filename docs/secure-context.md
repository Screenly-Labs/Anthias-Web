# Secure context

The player will not start on a plain `http://` LAN address. It shows a
**Storage unavailable** screen instead, because everything it needs to be a
signage player is gated behind a secure context:

- **OPFS**, where the playlist and every uploaded file live. Without it there
  is no database.
- **The service worker**, which serves stored media to the `<video>` and
  `<img>` elements with range requests.
- **`crypto.subtle`**, used to key uploads for dedupe.
- **`navigator.locks`**, which keeps two tabs from writing the document at
  once.
- **The screen wake lock**, so the panel does not sleep.

A secure context means HTTPS, or `localhost` on the device itself. An IP
address like `http://192.168.1.50:8080` is neither, however local it feels.

The rest of this page is the workaround for when a certificate genuinely is
not available. Prefer the real fixes:

- Serve over HTTPS. A hostname with a public DNS record can get a free
  certificate through a DNS-01 challenge without exposing the box.
- Serve from `localhost` on the device, with the built files on the device
  itself. A signage player with no server is well suited to this.
- Use the hosted deployment, GitHub Pages or otherwise, which is HTTPS by
  default.

## Managed devices: the policy

`OverrideSecurityRestrictionsOnInsecureOrigin` tells Chrome to treat named
origins as trustworthy. This is the only approach that survives updates and
reprovisioning, and the only practical one on a managed ChromeOS kiosk, where
there is no command line to add flags to.

- **ChromeOS / Chrome Enterprise**: Admin console, Devices → Chrome →
  Settings → Users & browsers → *Override insecure origin restrictions*, then
  list the origin.
- **Windows**: `HKLM\SOFTWARE\Policies\Google\Chrome\OverrideSecurityRestrictionsOnInsecureOrigin`
  as a list of origins.
- **Linux**: `/etc/opt/chrome/policies/managed/anthias.json`

  ```json
  { "OverrideSecurityRestrictionsOnInsecureOrigin": ["http://192.168.1.50:8080"] }
  ```

- **macOS**: distribute the same key in a configuration profile for
  `com.google.Chrome`.

Check it applied at `chrome://policy`. The player itself tells you at
`#/manage/system`: Storage reports a figure, and Service worker reads
"active".

## Unmanaged devices: a launch flag

```bash
chromium \
  --unsafely-treat-insecure-origin-as-secure=http://192.168.1.50:8080 \
  --user-data-dir=/var/lib/anthias-web/profile \
  --app=http://192.168.1.50:8080/
```

Two things bite people here:

- **The flag needs its own profile directory.** Chrome documents
  `--user-data-dir` as a requirement for this flag, and without it the flag is
  quietly ignored. On a kiosk you want a persistent profile anyway, so point
  it somewhere that survives reboots rather than at a temporary directory.
- **Give the exact origin**, scheme and port included. `192.168.1.50` on its
  own does not match, and neither does a wildcard. Several origins go in one
  comma-separated list.

The flag belongs to the browser process, so it has to be on the launch that
starts Chrome. Adding it to a second invocation while a browser is already
running does nothing.

## Testing quickly

`chrome://flags/#unsafely-treat-insecure-origin-as-secure` → Enabled, with
the origin in the text box, then restart the browser. Good for confirming
that the origin is the whole problem. Not a deployment mechanism: flags are
per-profile and updates reset them.

## What this does not fix

The origin is treated as trustworthy; it does not become trustworthy. Traffic
is still plaintext, so anyone on that network can read and rewrite what the
screen displays, including the media it downloads. On a flat office network
that is a real risk, not a theoretical one.

Nor does it travel. The permission lives in one browser profile on one
device, so a second screen, a reimaged device or a colleague opening the
management UI from a laptop all hit the same wall. Every extra place you have
to repeat this is an argument for a certificate.

Storage is per origin, so a move from `http://192.168.1.50:8080` to a proper
HTTPS hostname later starts every screen empty. Take a backup from System
info first, and restore it on the new origin: the restore rewrites media
paths to the origin it is running on.
