# Linux

The closest thing to how Anthias itself runs, and the best option after
ChromeOS: no licence, full control of the session, and a compositor that does
what it is told.

Two shapes below. Use `cage` if the box has a modern GPU driver and you want
the smallest possible session; use X with a bare window manager if you need
something familiar to debug.

## Shared: a dedicated user and autologin

```bash
sudo useradd -m -G video,input signage
```

Autologin on tty1 with systemd:

```bash
sudo systemctl edit getty@tty1
```

```ini
[Service]
ExecStart=
ExecStart=-/sbin/agetty --autologin signage --noclear %I $TERM
```

## Option A: cage (Wayland)

`cage` is the kiosk compositor Anthias already uses for its Pi 5 and x86
viewers. It runs exactly one application, fullscreen, with no decorations and
nothing to escape to.

```bash
sudo apt install cage chromium
```

`/etc/systemd/system/anthias-web.service`:

```ini
[Unit]
Description=Anthias Web player
After=systemd-user-sessions.service

[Service]
User=signage
PAMName=login
TTYPath=/dev/tty1
Environment=XDG_RUNTIME_DIR=/run/user/1000
Environment=WLR_LIBINPUT_NO_DEVICES=1
ExecStart=/usr/bin/cage -d -- /usr/bin/chromium \
  --kiosk \
  --app=https://signage.example.com/ \
  --user-data-dir=/home/signage/.anthias-web \
  --autoplay-policy=no-user-gesture-required \
  --noerrdialogs \
  --disable-session-crashed-bubble \
  --disable-features=TranslateUI \
  --check-for-update-interval=604800
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now anthias-web
```

## Option B: X with openbox

```bash
sudo apt install xorg openbox unclutter chromium
```

`/home/signage/.xsession`:

```bash
#!/bin/sh
xset s off          # no screensaver
xset -dpms          # no display power management
xset s noblank
unclutter -idle 1 & # hide the cursor
openbox-session &
exec chromium --kiosk --app=https://signage.example.com/ \
  --user-data-dir=/home/signage/.anthias-web \
  --autoplay-policy=no-user-gesture-required \
  --noerrdialogs --disable-session-crashed-bubble
```

Start X from the autologin shell by adding `[ "$(tty)" = "/dev/tty1" ] && exec
startx` to `~/.bash_profile`.

## The profile is the device's data

`--user-data-dir` is where origin-private storage lives, so that directory
**is** the playlist and the media. Consequences:

- Never `--incognito`, never `--guest`, never a temporary profile: the device
  would start empty after every reboot.
- Back it up with the app's own zip export, not by copying the profile, since
  a half-copied profile is worse than none.
- Deleting it resets the device. Which is the fastest way to reprovision.

## HTTPS or localhost, nothing else

The player needs a secure context. Serving it from a LAN box over plain HTTP
does not degrade it, it stops it starting. Either serve over HTTPS with a real
certificate, run it on `localhost` on the same machine, or, if you must,
launch with:

```bash
--unsafely-treat-insecure-origin-as-secure=http://192.168.1.50:8080 \
  --user-data-dir=/var/lib/anthias-web/profile
```

The flag is ignored without its own profile directory, and the origin has to
match exactly, port included. [docs/secure-context.md](secure-context.md) has
the managed-device policy, which is the better answer where there is one, and
what the workaround does not fix.

## Rotation

The CSS transform in Settings rotates the content. Rotating the output is
better where you can:

```bash
# Wayland/cage
WLR_OUTPUT_TRANSFORM=90 cage -- chromium ...

# X
xrandr --output HDMI-1 --rotate left
```

## The extension

Load it from disk during development:

```bash
--load-extension=/opt/anthias-web-extension
```

Recent Chrome versions restrict `--load-extension`; check it still applies on
your build before relying on it, and fall back to a packed CRX with the
`ExtensionInstallForcelist` policy in
`/etc/opt/chrome/policies/managed/anthias.json` if not.

## Checklist

- [ ] Autologin reaches the session with no password prompt
- [ ] Screen never blanks (`xset q`, or the compositor's own setting)
- [ ] Profile directory is persistent and not a tmpfs
- [ ] `systemctl restart anthias-web` brings playback back
- [ ] Pull the power and confirm it boots into playback
