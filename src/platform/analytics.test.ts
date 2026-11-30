import { describe, expect, test } from 'bun:test'

import { createAsset, createDocument, type AnthiasDb } from '../data/types.ts'
import {
  analyticsBuildEnabled,
  assetCounts,
  buildPayload,
  DEVICE_ID_KEY,
  deviceId,
  osFamily,
  SENT_AT_KEY,
  sendTelemetry,
  shouldSend,
  TELEMETRY_COOLDOWN_MS,
  type DeviceFacts,
} from './analytics.ts'

const FACTS: DeviceFacts = {
  clientId: 'abc123def456ghi',
  version: '26.8.0',
  branch: 'master',
  commit: '9e56f94',
  deviceType: 'chromeos',
  resolution: '1920x1080',
  tlsEnabled: true,
}

function docWith(...assets: Parameters<typeof createAsset>[0][]): AnthiasDb {
  const doc = createDocument()
  doc.assets = assets.map((partial) => createAsset(partial))
  return doc
}

class MemoryStorage implements Storage {
  #items = new Map<string, string>()
  get length() {
    return this.#items.size
  }
  clear() {
    this.#items.clear()
  }
  getItem(key: string) {
    return this.#items.get(key) ?? null
  }
  key(index: number) {
    return [...this.#items.keys()][index] ?? null
  }
  removeItem(key: string) {
    this.#items.delete(key)
  }
  setItem(key: string, value: string) {
    this.#items.set(key, value)
  }
}

describe('buildPayload', () => {
  test('sends device_active with Anthias parameter names plus platform', () => {
    const payload = buildPayload(createDocument(), FACTS)

    expect(payload.client_id).toBe(FACTS.clientId)
    expect(payload.events).toHaveLength(1)
    const [event] = payload.events
    expect(event?.name).toBe('device_active')
    expect(event?.params).toEqual({
      version_name: '26.8.0',
      branch: 'master',
      commit_short: '9e56f94',
      device_type: 'chromeos',
      hardware_model: 'unknown',
      is_balena: false,
      resolution: '1920x1080',
      audio_output: 'muted',
      tls_enabled: true,
      asset_count: 0,
      asset_image_count: 0,
      asset_video_count: 0,
      asset_webpage_count: 0,
      is_controller: false,
      is_managed: false,
      platform: 'anthias-web',
    })
  })

  test('stays under the GA4 limit of 25 parameters per event', () => {
    const payload = buildPayload(createDocument(), { ...FACTS, debug: true })
    expect(Object.keys(payload.events[0]?.params ?? {}).length).toBeLessThanOrEqual(25)
  })

  test('carries no asset names, URLs or player name', () => {
    const doc = docWith(
      {
        name: 'Quarterly results',
        uri: 'https://intranet.example.com/secret',
        mimetype: 'text/html',
        is_enabled: true,
      },
      {
        name: 'lobby.mp4',
        uri: '/media/0123.mp4',
        mimetype: 'video/mp4',
        is_enabled: true,
      },
    )
    doc.settings.player_name = 'Front desk'

    const body = JSON.stringify(buildPayload(doc, FACTS))
    expect(body).not.toContain('Quarterly')
    expect(body).not.toContain('example.com')
    expect(body).not.toContain('lobby')
    expect(body).not.toContain('media')
    expect(body).not.toContain('Front desk')
  })

  test('reports audio as browser when unmuted', () => {
    const doc = createDocument()
    doc.settings.audio_muted = false
    expect(buildPayload(doc, FACTS).events[0]?.params.audio_output).toBe(
      'browser',
    )
  })

  test('falls back to unknown for missing build info', () => {
    const params = buildPayload(createDocument(), {
      ...FACTS,
      version: '',
      branch: '',
      commit: '',
    }).events[0]?.params
    expect(params?.version_name).toBe('unknown')
    expect(params?.branch).toBe('unknown')
    expect(params?.commit_short).toBe('unknown')
  })

  test('adds debug_mode only when asked', () => {
    expect(
      buildPayload(createDocument(), FACTS).events[0]?.params,
    ).not.toHaveProperty('debug_mode')
    expect(
      buildPayload(createDocument(), { ...FACTS, debug: true }).events[0]
        ?.params.debug_mode,
    ).toBe(true)
  })
})

describe('assetCounts', () => {
  test('counts enabled assets by type, streams in the total only', () => {
    const doc = docWith(
      { mimetype: 'image/png', is_enabled: true },
      { mimetype: 'image/jpeg', is_enabled: true },
      { mimetype: 'video/mp4', is_enabled: true },
      { mimetype: 'text/html', is_enabled: true },
      { mimetype: 'application/x-mpegurl', is_enabled: true },
      { mimetype: 'video/webm', is_enabled: false },
    )
    expect(assetCounts(doc.assets)).toEqual({
      asset_count: 5,
      asset_image_count: 2,
      asset_video_count: 1,
      asset_webpage_count: 1,
    })
  })
})

describe('shouldSend', () => {
  const now = 1_800_000_000_000

  test('never sends outside a production build', () => {
    expect(shouldSend(createDocument(), null, now, false)).toBe(false)
  })

  test('bun test is not a production build', () => {
    expect(analyticsBuildEnabled()).toBe(false)
  })

  test('honours the opt-out', () => {
    const doc = createDocument()
    doc.settings.analytics_opt_out = true
    expect(shouldSend(doc, null, now, true)).toBe(false)
  })

  test('opt-out defaults to off', () => {
    expect(createDocument().settings.analytics_opt_out).toBe(false)
  })

  test('sends at most once per cooldown', () => {
    const doc = createDocument()
    expect(shouldSend(doc, null, now, true)).toBe(true)
    expect(shouldSend(doc, now - 1000, now, true)).toBe(false)
    expect(shouldSend(doc, now - TELEMETRY_COOLDOWN_MS, now, true)).toBe(true)
  })

  test('a clock that went backwards does not silence the device', () => {
    expect(shouldSend(createDocument(), now + 60_000, now, true)).toBe(true)
  })
})

describe('deviceId', () => {
  test('mints a 15-character id once and keeps it', () => {
    const storage = new MemoryStorage()
    const id = deviceId(storage)
    expect(id).toMatch(/^[a-z0-9]{15}$/)
    expect(deviceId(storage)).toBe(id)
    expect(storage.getItem(DEVICE_ID_KEY)).toBe(id)
  })
})

describe('osFamily', () => {
  test('maps user agents to a coarse OS', () => {
    expect(
      osFamily(
        'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/120.0 Safari/537.36',
      ),
    ).toBe('chromeos')
    expect(
      osFamily('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0'),
    ).toBe('windows')
    expect(osFamily('Mozilla/5.0 (X11; Linux x86_64) Chrome/120.0')).toBe(
      'linux',
    )
    expect(
      osFamily('Mozilla/5.0 (Linux; Android 13; TV) Chrome/120.0'),
    ).toBe('android')
    expect(
      osFamily('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Chrome/120.0'),
    ).toBe('macos')
    expect(osFamily('')).toBe('unknown')
  })
})

describe('sendTelemetry', () => {
  const now = 1_800_000_000_000

  function fakeFetch(fail = false) {
    const calls: { url: string; init: RequestInit }[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      if (fail) throw new TypeError('Failed to fetch')
      return new Response(null, { status: 204 })
    }) as unknown as typeof fetch
    return { calls, fetcher }
  }

  test('posts the payload to the Measurement Protocol and starts the cooldown', async () => {
    const storage = new MemoryStorage()
    const { calls, fetcher } = fakeFetch()
    const doc = docWith({ mimetype: 'image/png', is_enabled: true })

    const sent = await sendTelemetry(() => doc, {
      storage,
      fetcher,
      now: () => now,
      buildEnabled: true,
    })

    expect(sent).toBe(true)
    expect(calls).toHaveLength(1)
    const call = calls[0]!
    expect(call.url).toStartWith('https://www.google-analytics.com/mp/collect?')
    expect(call.url).toContain('measurement_id=G-S3VX8HTPK7')
    expect(call.url).toContain('api_secret=')
    expect(call.init.method).toBe('POST')
    const body = JSON.parse(String(call.init.body))
    expect(body.client_id).toBe(storage.getItem(DEVICE_ID_KEY))
    expect(body.events[0].name).toBe('device_active')
    expect(body.events[0].params.asset_image_count).toBe(1)
    expect(storage.getItem(SENT_AT_KEY)).toBe(String(now))

    // Within the cooldown: nothing more goes out.
    expect(
      await sendTelemetry(() => doc, {
        storage,
        fetcher,
        now: () => now + 1000,
        buildEnabled: true,
      }),
    ).toBe(false)
    expect(calls).toHaveLength(1)
  })

  test('sends nothing when opted out', async () => {
    const { calls, fetcher } = fakeFetch()
    const doc = createDocument()
    doc.settings.analytics_opt_out = true

    expect(
      await sendTelemetry(() => doc, {
        storage: new MemoryStorage(),
        fetcher,
        buildEnabled: true,
      }),
    ).toBe(false)
    expect(calls).toHaveLength(0)
  })

  test('sends nothing outside a production build by default', async () => {
    const { calls, fetcher } = fakeFetch()
    expect(
      await sendTelemetry(() => createDocument(), {
        storage: new MemoryStorage(),
        fetcher,
      }),
    ).toBe(false)
    expect(calls).toHaveLength(0)
  })

  test('a failed POST leaves no cooldown, so the next tick retries', async () => {
    const storage = new MemoryStorage()
    const { calls, fetcher } = fakeFetch(true)

    expect(
      await sendTelemetry(() => createDocument(), {
        storage,
        fetcher,
        now: () => now,
        buildEnabled: true,
      }),
    ).toBe(false)
    expect(calls).toHaveLength(1)
    expect(storage.getItem(SENT_AT_KEY)).toBeNull()
  })
})
