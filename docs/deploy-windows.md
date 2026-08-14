# Windows

Workable, and common in retail where the hardware is already a Windows box.
The tricky parts are all OS-side: logging in without a human, and stopping
Windows from sleeping, locking or rebooting for updates in the middle of the
day.

## Auto-login

```
netplwiz
```

Uncheck "Users must enter a user name and password to use this computer",
enter the credentials once. On a domain-joined machine this checkbox may be
hidden; use Sysinternals **Autologon** instead, which writes the same
registry values with the password stored as an LSA secret rather than in
plain text.

## Launch on login

Put a shortcut in the startup folder (`Win+R` → `shell:startup`) with:

```
"C:\Program Files\Google\Chrome\Application\chrome.exe"
  --kiosk
  --app=https://signage.example.com/
  --user-data-dir=C:\anthias-web-profile
  --autoplay-policy=no-user-gesture-required
  --noerrdialogs
  --disable-session-crashed-bubble
  --disable-features=TranslateUI
```

Task Scheduler is the better option if you want it to restart when it dies:
trigger *At log on*, action the same command, and on the Settings tab enable
"Restart the task if it fails" with a 1 minute interval.

## Stop Windows getting in the way

```powershell
# Never sleep, never turn the display off, on AC power
powercfg /change standby-timeout-ac 0
powercfg /change monitor-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

# Don't lock the screen
reg add "HKLM\SOFTWARE\Policies\Microsoft\Windows\Personalization" /v NoLockScreen /t REG_DWORD /d 1 /f
```

Set Windows Update active hours to cover opening hours, or configure a
maintenance window, so a restart lands overnight rather than mid-display.

## The profile is the device's data

`--user-data-dir` holds origin-private storage, which is the playlist and
every uploaded file. Never use incognito or a temporary profile: the device
would start empty on every launch. Back up with the app's zip export rather
than by copying the folder.

## Assigned Access

Windows has its own kiosk mode, which locks the account to a single app and
hides the shell entirely:

Settings → Accounts → Other users → **Set up a kiosk**, then choose Chrome and
give it the player URL.

It is more locked-down than a startup shortcut and worth using on a machine
that the public can reach. The trade is that debugging is harder: you cannot
alt-tab out to look at anything.

## The extension

Packed CRX plus the `ExtensionInstallForcelist` policy under
`HKLM\SOFTWARE\Policies\Google\Chrome\ExtensionInstallForcelist`. On an
unmanaged machine, `--load-extension=C:\anthias-web-extension` works on some
Chrome builds and is restricted on others; check before relying on it.

## Checklist

- [ ] Machine boots to the desktop with no password prompt
- [ ] Chrome launches fullscreen on login
- [ ] Sleep, display timeout and lock screen all disabled
- [ ] Update active hours cover business hours
- [ ] Profile path is on a persistent drive
- [ ] Pull the power and confirm it boots into playback
