# Parity with Anthias

What a browser can and cannot do, measured against
[Anthias](https://github.com/Screenly/Anthias) running on a Pi or an x86 box.
Behaviour that exists in both is a port of the upstream logic, not a
re-invention.

## Works

| Capability | Notes |
|---|---|
| Images (PNG, JPEG, WebP, AVIF, GIF, SVG) | Decoded before the crossfade, so no half-painted frames |
| Video (H.264, VP9, AV1 in MP4/WebM) | Hardware decode where the device has it |
| HLS streams | `hls.js`, loaded on demand; native where the browser has it |
| Web page assets | Needs the extension for most sites, see below |
| Signage apps | Full port of upstream's store: the live catalogue, manifest-driven config forms, launch-URL composition, and reconfiguration from the edit form |
| Scheduling: date ranges, play days, time windows, overnight windows | Line-for-line port of `scheduling.py` and `Asset.is_active` |
| Shuffle, play order, per-asset duration | Including upstream's end-of-cycle reshuffle |
| Drag to reorder | Ported from upstream's own pointer-events implementation |
| Offline playback | Media in OPFS, shell in the service worker cache |
| Screen rotation | CSS transform; real rotation via the OS is better where available |
| Splash screen | Minus the device IP and QR code, which a page cannot read |
| Playback error tracking and auto-disable | Three consecutive failures takes an asset out of rotation, never while the device is offline |
| Video stall detection | `currentTime` not advancing for 10s is treated as a failure |
| Backup and restore | Zip of the document plus media |
| Upload validation | Refuses what the device cannot decode, with the reason |

## Different by necessity

| Capability | Anthias | Anthias Web |
|---|---|---|
| App location picker | Leaflet map | A lat/lng pair; same value shape and launch URL |
| App setting groups | `x-group` renders grouped | Rendered as a flat list |
| Storage | SQLite plus a media directory | One JSON document plus media in OPFS |
| Asset checksum | md5 of the file | SHA-256 dedupe key, sampled for files over 16MB, so the values are not comparable between the two |
| Authentication | Basic auth on the management UI | A PIN on the management route; there is no server to authenticate against |
| Remote management | The device serves its own UI on the LAN | Configured on the device itself; there is no server in a browser tab |
| System info | Load average, uptime, device model, temperature | Storage estimate, device memory, screen, browser build, extension status |
| Debug logging | Raises the viewer's log level; output goes to journald | Appends to `debug.log` in origin-private storage (8 MB, oldest dropped first), shown on System info with a download button, and mirrored to the browser console; a kiosk has no reachable journal or terminal |
| Date format | Formats the Flatpickr date pickers on the asset form | Applies where the app renders a date itself; the `datetime-local` pickers are native controls and follow the device locale, which no page can override |
| Recovery | systemd and Docker restart policies | In-page watchdog, plus the extension for anything process-level |

## Dropped

| Capability | Why |
|---|---|
| RTSP | No browser support at any level |
| DASH streams | Possible with dash.js, not implemented; HLS covers the signage cases we have seen |
| Asset reachability checks | CORS makes a cross-origin HEAD meaningless from a page, so the column would lie |
| Local `file://` assets | A page cannot read arbitrary paths; upload instead |
| HDMI/CEC control, audio output device selection | Not exposed to a page. The extension can select audio devices in a managed kiosk |
| Transcoding on device | Deliberate: `ffmpeg.wasm` is an order of magnitude slower than native, and Anthias does not transcode on-device either |
| Multi-screen fleet management | Out of scope by design |

## Needs the extension

| Capability | Without it |
|---|---|
| Web page assets | Most sites render blank: `X-Frame-Options` and CSP `frame-ancestors` cannot be bypassed from inside the page |
| Recovery from a crashed or wedged page | In-page watchdog handles stalled assets and a hung main thread; a dead renderer needs an outside process. ChromeOS kiosk relaunches after a crash, which covers the worst case there |
| Launch on boot, stay fullscreen, block navigation away | The OS or the platform setup does it instead |
| Reboot, restart the session | Not available |

## Browser support

Chromium only: Chrome, Edge, Brave, ChromeOS. Firefox and Safari are untested
and unsupported. The blockers are OPFS behaviour, `declarativeNetRequest` for
the extension, and codec coverage; nothing rules them out later.
