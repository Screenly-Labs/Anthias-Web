# ChromeOS kiosk

The primary target. ChromeOS runs the player as a kiosk web app, relaunches it
after a crash, and survives power loss without any of the setup the other
platforms need.

## What you need

- A device enrolled in Chrome Enterprise, with a **Chrome Enterprise Upgrade**
  or a **Kiosk & Signage Upgrade** licence. Kiosk mode is a managed feature;
  an unenrolled Chromebook cannot do this. (An unenrolled device can still run
  the player fullscreen with the companion extension: see
  [deploy-linux.md](deploy-linux.md) for the general shape of that.)
- The player deployed to an HTTPS origin. A kiosk has no command line to add
  flags to, so an internal `http://` address needs the
  `OverrideSecurityRestrictionsOnInsecureOrigin` policy:
  [secure-context.md](secure-context.md).

Chrome Apps in kiosk are finished: ChromeOS 150 (July 2026) was the last
release that ran them, and 151 dropped support, with LTS carrying to April
2027. Web app kiosk is the only forward path, which is what this player is.

## Set up the kiosk app

1. Admin console → Devices → Chrome → Apps & extensions → **Kiosks**.
2. Select the org unit holding the signage devices.
3. **Add** → *Add by URL* → the player URL, for example
   `https://signage.example.com/`.
4. Set it as the **auto-launch app** so a reboot goes straight to playback.

The player is a PWA with a manifest, so ChromeOS treats it as an installable
web app rather than a bookmark: it launches fullscreen with no browser UI.

## Add the companion extension

Without it, web page assets mostly render blank (`X-Frame-Options`) and
recovery is limited to what the page can do to itself.

1. Package `extension/` as a CRX, or publish it to the Chrome Web Store
   (unlisted is fine).
2. Admin console → the same kiosk app → **Extensions** → force-install the
   extension alongside the kiosk app.
3. Nothing else: the extension learns the player's address the first time the
   kiosk app runs. Check its options page on a test device if you want to
   confirm what it found.

In a kiosk session the OS launches the player itself, and the extension
detects that rather than opening a second window.

## Policies worth setting

| Policy | Value | Why |
|---|---|---|
| `AutoplayAllowed` | `true` | Sound. See [autoplay.md](autoplay.md) |
| `DeviceRebootOnShutdown` | `true` | A pulled plug comes back up playing |
| `PowerManagementIdleSettings` | screen never dims or sleeps | The player holds a wake lock, but the OS policy is authoritative |
| `DeviceScheduledReboot` | weekly, out of hours | Cheap insurance against slow leaks |
| `DeviceLoginScreenDisplayRotation` / display settings | as needed | Rotating in the OS beats the CSS transform, which does not rotate native fullscreen video paths |

## Storage

The player keeps its playlist and media in origin-private storage. Ask for
persistence on the System info page after first setup; on an installed kiosk
web app it is normally granted without a prompt.

Two things wipe it: clearing the device, and changing the player's origin.
Take a backup (Settings → Backup & restore) before either.

## Checklist

- [ ] Kiosk app added by URL and set to auto-launch
- [ ] Extension force-installed and pointed at the same URL
- [ ] `AutoplayAllowed` set if the content has sound
- [ ] Power management set to never sleep
- [ ] Persistence granted (System info shows **Persisted: Yes**)
- [ ] Reboot the device and confirm it comes back playing on its own
