# macOS

The weakest of the four. macOS has no kiosk mode worth the name: there is no
supported way to lock a session to one app, and the OS will happily show
notifications, update prompts and the Dock over your content. It works, and
it is fine for a demo, a lobby Mac mini someone checks on, or development. For
a screen that has to run unattended for months, pick another platform.

## Auto-login

System Settings → Users & Groups → Automatically log in as → the signage
account. Requires FileVault to be off, which is itself a reason to keep
anything sensitive off the machine.

## Launch on login

System Settings → General → Login Items → **+** and add a small wrapper
script, or add this to a launch agent at
`~/Library/LaunchAgents/io.screenly.anthias.web.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
  <dict>
    <key>Label</key>
    <string>io.screenly.anthias.web</string>
    <key>ProgramArguments</key>
    <array>
      <string>/Applications/Google Chrome.app/Contents/MacOS/Google Chrome</string>
      <string>--kiosk</string>
      <string>--app=https://signage.example.com/</string>
      <string>--user-data-dir=/Users/signage/anthias-web-profile</string>
      <string>--autoplay-policy=no-user-gesture-required</string>
      <string>--noerrdialogs</string>
      <string>--disable-session-crashed-bubble</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
  </dict>
</plist>
```

```bash
launchctl load ~/Library/LaunchAgents/io.screenly.anthias.web.plist
```

`KeepAlive` is what relaunches Chrome if it exits, which is the closest thing
macOS offers to the systemd restart on Linux.

## Stop it sleeping

```bash
# Never sleep the display or the machine while on power
sudo pmset -c displaysleep 0 sleep 0 disksleep 0

# Belt and braces: hold a power assertion for as long as the player runs
caffeinate -dimsu &
```

Also turn off the screen saver (System Settings → Lock Screen → Start Screen
Saver when inactive → Never) and set "Require password after screen saver
begins" to Never.

## Hide the interface

`--kiosk` gets Chrome fullscreen with no browser UI. The Dock and menu bar
still auto-show on hover near the edges, and there is no supported way to
remove them for a fullscreen app. Setting the Dock to auto-hide and moving it
to a screen edge the content doesn't reach is the usual compromise.

## The profile is the device's data

`--user-data-dir` holds origin-private storage, so that directory is the
playlist and the media. Don't use incognito or a temporary profile, and back
up with the app's zip export rather than by copying the folder. Time Machine
backing up a live profile is not a reliable restore path.

## Known rough edges

- macOS update prompts appear over the content and need dismissing.
- A disconnected and reconnected display can leave the window on the wrong
  screen; `KeepAlive` plus a scheduled nightly relaunch works around it.
- No supported way to prevent a user with a keyboard from leaving the app.

## Checklist

- [ ] Auto-login reaches the desktop with no prompt
- [ ] Launch agent starts Chrome fullscreen
- [ ] `pmset -g` shows sleep and displaysleep at 0
- [ ] Screen saver and password-on-wake are off
- [ ] Profile directory is persistent
- [ ] Reboot and confirm it comes back playing
