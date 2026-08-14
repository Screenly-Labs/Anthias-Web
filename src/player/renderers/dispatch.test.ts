import { describe, expect, test } from 'bun:test'

import { DEFAULT_SETTINGS, createAsset } from '../../data/types.ts'
import { rendererKind } from './index.ts'
import { assetDurationMs, streamingDurationMs } from './types.ts'
import { clampRefreshInterval } from './web.ts'

describe('rendererKind', () => {
  test('dispatches on the mimetype prefix', () => {
    expect(rendererKind(createAsset({ mimetype: 'image/png' }))).toBe('image')
    expect(rendererKind(createAsset({ mimetype: 'image/heic' }))).toBe('image')
    expect(rendererKind(createAsset({ mimetype: 'video/mp4' }))).toBe('video')
  })

  test('treats streaming manifests as video', () => {
    expect(
      rendererKind(createAsset({ mimetype: 'application/x-mpegURL' })),
    ).toBe('video')
    expect(
      rendererKind(createAsset({ mimetype: 'application/dash+xml' })),
    ).toBe('video')
  })

  test('falls back to web, so a bare URL asset still plays', () => {
    expect(rendererKind(createAsset({ mimetype: 'text/html' }))).toBe('web')
    expect(rendererKind(createAsset({ mimetype: null }))).toBe('web')
  })
})

describe('assetDurationMs', () => {
  test('uses the asset duration in seconds', () => {
    expect(assetDurationMs(createAsset({ duration: 15 }), DEFAULT_SETTINGS)).toBe(
      15000,
    )
  })

  test('falls back to the default for null or zero', () => {
    expect(assetDurationMs(createAsset({ duration: null }), DEFAULT_SETTINGS)).toBe(
      10000,
    )
    expect(assetDurationMs(createAsset({ duration: 0 }), DEFAULT_SETTINGS)).toBe(
      10000,
    )
  })

  test('streaming duration comes from its own setting', () => {
    expect(streamingDurationMs(DEFAULT_SETTINGS)).toBe(300000)
  })
})

describe('clampRefreshInterval', () => {
  test('clamps to the allowed range', () => {
    expect(clampRefreshInterval(60)).toBe(60)
    expect(clampRefreshInterval(-5)).toBe(0)
    expect(clampRefreshInterval(999999)).toBe(86400)
  })

  test('coerces junk to 0', () => {
    expect(clampRefreshInterval(undefined)).toBe(0)
    expect(clampRefreshInterval('abc')).toBe(0)
    expect(clampRefreshInterval({})).toBe(0)
    expect(clampRefreshInterval('30')).toBe(30)
  })
})
