import { describe, expect, test } from 'bun:test'

import { checkAssetUri, normaliseAssetUri } from './uri.ts'

describe('normaliseAssetUri', () => {
  test('adds https when the operator omits the scheme', () => {
    // Without this, "google.com" is a relative path and the iframe
    // loads the player inside itself.
    expect(normaliseAssetUri('google.com')).toBe('https://google.com')
    expect(normaliseAssetUri('  example.com/news  ')).toBe(
      'https://example.com/news',
    )
  })

  test('leaves an explicit scheme alone', () => {
    expect(normaliseAssetUri('http://example.com')).toBe('http://example.com')
    expect(normaliseAssetUri('https://example.com')).toBe('https://example.com')
    expect(normaliseAssetUri('rtsp://cam.local/stream')).toBe(
      'rtsp://cam.local/stream',
    )
  })

  test('leaves local media paths alone', () => {
    expect(normaliseAssetUri('/Anthias-Web/media/a.png')).toBe(
      '/Anthias-Web/media/a.png',
    )
  })

  test('handles an empty value', () => {
    expect(normaliseAssetUri('   ')).toBe('')
  })
})

describe('checkAssetUri', () => {
  test('accepts http, https and local media', () => {
    expect(checkAssetUri('https://example.com')).toEqual({ ok: true })
    expect(checkAssetUri('http://example.com')).toEqual({ ok: true })
    expect(checkAssetUri('/Anthias-Web/media/a.png')).toEqual({ ok: true })
  })

  test('rejects an empty or malformed value', () => {
    expect(checkAssetUri('')).toMatchObject({ ok: false })
    expect(checkAssetUri('http://')).toMatchObject({ ok: false })
  })

  test('rejects schemes a browser cannot play', () => {
    expect(checkAssetUri('rtsp://cam.local/stream')).toMatchObject({
      ok: false,
      reason: expect.stringContaining('rtsp'),
    })
    expect(checkAssetUri('file:///etc/passwd')).toMatchObject({ ok: false })
  })
})
