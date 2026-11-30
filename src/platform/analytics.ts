// Anonymous usage analytics, the same as Anthias sends.
//
// Anthias posts one GA4 `device_active` event per device per day from
// its server (src/anthias_server/lib/telemetry.py), over the Measurement
// Protocol. This is that event from the browser: same property, same
// event name, same parameters, so a web player lands in the same
// reports, plus a `platform` parameter to tell the two apart.
//
// Measurement Protocol rather than gtag.js, because it is one POST and
// loads no third-party script: nothing Google serves ever runs in the
// page. The payload is counts and types only. No asset names, URLs or
// titles, and no player name.
//
// Off in the dev server and in `bun test` (import.meta.env.PROD is only
// true in a production build), and off when the operator opts out in
// Settings. A build can default the opt-out on with
// VITE_ANALYTICS_OPT_OUT=true.

import { withLock } from '../data/lock.ts'
import type { AnthiasDb, Asset } from '../data/types.ts'
import { debugLog } from '../lib/log.ts'
import { rendererKind } from '../player/renderers/index.ts'
import { isStream } from '../player/renderers/video.ts'

// The Anthias property. Overridable for a fork that wants its own.
export const ANALYTICS_MEASURE_ID: string =
  import.meta.env.VITE_ANALYTICS_MEASURE_ID ?? 'G-S3VX8HTPK7'
export const ANALYTICS_API_SECRET: string =
  import.meta.env.VITE_ANALYTICS_API_SECRET ?? 'G8NcBpRIS9qBsOj3ODK8gw'
export const ANALYTICS_URL = 'https://www.google-analytics.com/mp/collect'

export const PLATFORM = 'anthias-web'

/** Same cadence as Anthias: checked hourly, sent at most once a day.
 * The timestamp lives in localStorage so a page that reloads all day
 * (the stall watchdog does that) still sends once. */
export const TELEMETRY_COOLDOWN_MS = 24 * 60 * 60 * 1000
export const TELEMETRY_CHECK_MS = 60 * 60 * 1000

export const DEVICE_ID_KEY = 'anthias-web.device_id'
export const SENT_AT_KEY = 'anthias-web.telemetry_sent_at'
const DEVICE_ID_LENGTH = 15
const DEVICE_ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const LOCK = 'anthias-web.telemetry'

const BUILD = {
  version: import.meta.env.VITE_APP_VERSION ?? 'unknown',
  branch: import.meta.env.VITE_GIT_BRANCH ?? 'unknown',
  commit: import.meta.env.VITE_GIT_COMMIT ?? 'unknown',
}

/** Whether this build sends anything at all. */
export function analyticsBuildEnabled(): boolean {
  return import.meta.env.PROD === true
}

/** Marks events for GA's DebugView. Set at build time to check a
 * deployment end to end; never on in a normal build. */
const DEBUG_MODE = import.meta.env.VITE_ANALYTICS_DEBUG === 'true'

/** Everything about the device the payload reads, gathered in one
 * place so the builder stays pure. */
export type DeviceFacts = {
  clientId: string
  version: string
  branch: string
  commit: string
  /** Coarse OS family, the browser's answer to Anthias's board name. */
  deviceType: string
  /** `${width}x${height}` of the screen. */
  resolution: string
  tlsEnabled: boolean
  debug?: boolean
}

export type AnalyticsEvent = {
  name: string
  params: Record<string, string | number | boolean>
}

export type AnalyticsPayload = {
  client_id: string
  events: AnalyticsEvent[]
}

/** Enabled assets bucketed the way Anthias buckets its mimetypes. A
 * stream counts toward the total only, as Anthias's `streaming` type
 * does. */
export function assetCounts(assets: readonly Asset[]): Record<string, number> {
  const counts = {
    asset_count: 0,
    asset_image_count: 0,
    asset_video_count: 0,
    asset_webpage_count: 0,
  }
  for (const asset of assets) {
    if (!asset.is_enabled) continue
    counts.asset_count += 1
    if (isStream(asset)) continue
    const kind = rendererKind(asset)
    if (kind === 'image') counts.asset_image_count += 1
    else if (kind === 'video') counts.asset_video_count += 1
    else counts.asset_webpage_count += 1
  }
  return counts
}

/** The `device_active` event, with Anthias's parameter names. Fields
 * with no browser equivalent carry the value Anthias would send for a
 * device without them. */
export function buildPayload(
  doc: AnthiasDb,
  facts: DeviceFacts,
): AnalyticsPayload {
  const params: AnalyticsEvent['params'] = {
    version_name: facts.version || 'unknown',
    branch: facts.branch || 'unknown',
    commit_short: facts.commit || 'unknown',
    device_type: facts.deviceType,
    hardware_model: 'unknown',
    is_balena: false,
    resolution: facts.resolution,
    audio_output: doc.settings.audio_muted ? 'muted' : 'browser',
    tls_enabled: facts.tlsEnabled,
    ...assetCounts(doc.assets),
    // No controller and no managed mode in the browser yet.
    is_controller: false,
    is_managed: false,
    platform: PLATFORM,
  }
  if (facts.debug) params.debug_mode = true

  return {
    client_id: facts.clientId,
    events: [{ name: 'device_active', params }],
  }
}

export function shouldSend(
  doc: AnthiasDb,
  sentAt: number | null,
  now: number,
  buildEnabled: boolean = analyticsBuildEnabled(),
): boolean {
  if (!buildEnabled) return false
  if (doc.settings.analytics_opt_out) return false
  if (sentAt === null) return true
  // A clock that went backwards would otherwise silence the device
  // until it caught up again.
  if (sentAt > now) return true
  return now - sentAt >= TELEMETRY_COOLDOWN_MS
}

/** A random id kept per origin, like Anthias's `device_id` in Redis.
 * Not in the document, so restoring a backup on a second screen does
 * not make the two count as one. */
export function deviceId(storage: Storage = localStorage): string {
  const cached = storage.getItem(DEVICE_ID_KEY)
  if (cached) return cached
  const bytes = crypto.getRandomValues(new Uint8Array(DEVICE_ID_LENGTH))
  const id = Array.from(
    bytes,
    (byte) => DEVICE_ID_ALPHABET[byte % DEVICE_ID_ALPHABET.length],
  ).join('')
  storage.setItem(DEVICE_ID_KEY, id)
  return id
}

export function osFamily(userAgent: string): string {
  if (/CrOS/.test(userAgent)) return 'chromeos'
  if (/Android/.test(userAgent)) return 'android'
  if (/Windows/.test(userAgent)) return 'windows'
  if (/Mac OS X|Macintosh/.test(userAgent)) return 'macos'
  if (/Linux/.test(userAgent)) return 'linux'
  return 'unknown'
}

function deviceFacts(storage: Storage): DeviceFacts {
  return {
    clientId: deviceId(storage),
    version: BUILD.version,
    branch: BUILD.branch,
    commit: BUILD.commit,
    deviceType: osFamily(navigator.userAgent),
    resolution: `${screen.width}x${screen.height}`,
    tlsEnabled: location.protocol === 'https:',
    debug: DEBUG_MODE,
  }
}

function readSentAt(storage: Storage): number | null {
  const value = Number(storage.getItem(SENT_AT_KEY))
  return Number.isFinite(value) && value > 0 ? value : null
}

export type SendOptions = {
  storage?: Storage
  fetcher?: typeof fetch
  now?: () => number
  buildEnabled?: boolean
}

/** Send `device_active` if it is due. True if an event went out.
 *
 * Under a cross-tab lock, so a player tab and a management tab that
 * both tick at once send one event between them. */
export async function sendTelemetry(
  getDoc: () => AnthiasDb,
  options: SendOptions = {},
): Promise<boolean> {
  const storage = options.storage ?? localStorage
  const fetcher = options.fetcher ?? fetch
  const now = options.now ?? Date.now

  return await withLock(LOCK, async () => {
    const doc = getDoc()
    if (!shouldSend(doc, readSentAt(storage), now(), options.buildEnabled)) {
      return false
    }

    const url =
      `${ANALYTICS_URL}?measurement_id=${encodeURIComponent(ANALYTICS_MEASURE_ID)}` +
      `&api_secret=${encodeURIComponent(ANALYTICS_API_SECRET)}`
    try {
      // no-cors: the response is opaque, but GA answers 2xx even for a
      // malformed payload, so there is nothing in it to read. A text
      // body keeps it a simple request with no preflight.
      await fetcher(url, {
        method: 'POST',
        mode: 'no-cors',
        keepalive: true,
        body: JSON.stringify(buildPayload(doc, deviceFacts(storage))),
      })
    } catch (err) {
      // Offline, or blocked. No cooldown, so the next tick retries.
      debugLog('analytics', `Telemetry POST failed: ${String(err)}`)
      return false
    }

    storage.setItem(SENT_AT_KEY, String(now()))
    debugLog('analytics', 'Sent device_active')
    return true
  })
}

/** Checks now and then hourly. Returns the stop function. */
export function startTelemetry(getDoc: () => AnthiasDb): () => void {
  if (!analyticsBuildEnabled()) return () => {}

  const tick = () => {
    void sendTelemetry(getDoc).catch(() => {
      // Storage disabled, or similar. Telemetry never breaks the player.
    })
  }
  tick()
  const timer = setInterval(tick, TELEMETRY_CHECK_MS)
  return () => clearInterval(timer)
}
