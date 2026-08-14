# Autoplay

Chrome will not start media with sound until the origin has earned enough
engagement, and a signage device has nobody to click on things. Left alone,
video plays silently.

The player handles this by starting muted and reporting what it found: System
info shows **Sound: muted only** when the policy is blocking it. If you want
sound, pick one of the three fixes below, in this order of preference.

## Managed devices: the AutoplayAllowed policy

The right answer wherever there is management. Set it once and it applies to
every device in the org unit.

- **ChromeOS / Chrome Enterprise**: Admin console, Devices → Chrome → Settings
  → Users & browsers → *Allow media autoplay* → "Allow media to autoplay on
  all sites".
- **Windows**: `HKLM\SOFTWARE\Policies\Google\Chrome\AutoplayAllowed` = `1`
  (DWORD).
- **Linux**: `/etc/opt/chrome/policies/managed/anthias.json`

  ```json
  { "AutoplayAllowed": true }
  ```

- **macOS**: `sudo defaults write com.google.Chrome AutoplayAllowed -bool true`

`AutoplayAllowlist` is the narrower version, if you would rather allow one
origin than all of them:

```json
{ "AutoplayAllowlist": ["https://signage.example.com"] }
```

## Unmanaged devices: a launch flag

Add to the command line that starts Chrome:

```bash
--autoplay-policy=no-user-gesture-required
```

This has to be on the launch that starts the browser process. Adding it to a
second `chrome` invocation while a browser is already running does nothing,
because the flag belongs to the process, not the window.

## Testing quickly

`chrome://flags/#autoplay-policy` → "No user gesture is required". Fine for
checking that sound works at all; not a deployment mechanism, since flags are
per-profile and get reset by updates.

## What the player does regardless

- Starts every video muted when `audio_muted` is on (the default).
- If a video is unmuted and the browser refuses to play it, retries muted and
  records "Autoplay blocked with sound, playing muted" in the error log rather
  than stalling the playlist.
- Reports the probe result in System info, so an operator can tell the
  difference between "the file has no audio" and "the browser is blocking it".

## The other silence

If autoplay is allowed and there is still no sound, check the obvious ones
before blaming policy: `audio_muted` in Settings, the OS mixer, and whether
the display is the selected audio output. HDMI audio device selection is not
something a page can do; on a managed ChromeOS kiosk the companion extension
can, and everywhere else it is an OS setting.
