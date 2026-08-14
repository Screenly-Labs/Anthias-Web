import { describe, expect, test } from 'bun:test'

import {
  ValidationError,
  addAsset,
  appendError,
  clearErrors,
  compactPlayOrder,
  normalisePlayDays,
  patchAsset,
  removeAsset,
  reorderAssets,
  updateSettings,
} from './mutations.ts'
import {
  MAX_ERRORS,
  createAsset,
  createDocument,
  type AnthiasDb,
} from './types.ts'

function docWith(names: string[]): AnthiasDb {
  const doc = createDocument()
  for (const name of names) {
    addAsset(doc, createAsset({ asset_id: name, name }))
  }
  return doc
}

function order(doc: AnthiasDb): Array<[string, number]> {
  return doc.assets.map((asset) => [asset.name ?? '', asset.play_order])
}

describe('addAsset', () => {
  test('appends at the end of the playlist', () => {
    const doc = docWith(['a', 'b'])
    addAsset(doc, createAsset({ asset_id: 'c', name: 'c', play_order: 99 }))

    expect(order(doc)).toEqual([
      ['a', 0],
      ['b', 1],
      ['c', 2],
    ])
  })

  test('rejects an invalid asset before it reaches the document', () => {
    const doc = createDocument()

    expect(() =>
      addAsset(
        doc,
        createAsset({
          start_date: '2026-08-13T00:00:00.000Z',
          end_date: '2026-08-01T00:00:00.000Z',
        }),
      ),
    ).toThrow(ValidationError)
    expect(doc.assets).toHaveLength(0)
  })
})

describe('patchAsset', () => {
  test('merges fields and keeps the id', () => {
    const doc = docWith(['a'])
    const patched = patchAsset(doc, 'a', { name: 'renamed', duration: 30 })

    expect(patched.asset_id).toBe('a')
    expect(patched.name).toBe('renamed')
    expect(doc.assets[0]?.duration).toBe(30)
  })

  test('rejects an unknown asset', () => {
    expect(() => patchAsset(createDocument(), 'nope', {})).toThrow(
      ValidationError,
    )
  })

  test('rejects a half-set play window', () => {
    const doc = docWith(['a'])

    expect(() => patchAsset(doc, 'a', { play_time_from: '09:00:00' })).toThrow(
      /both ends/,
    )
    expect(doc.assets[0]?.play_time_from).toBeNull()
  })

  test('rejects an out-of-range refresh interval', () => {
    const doc = docWith(['a'])

    expect(() =>
      patchAsset(doc, 'a', { metadata: { refresh_interval_s: 999999 } }),
    ).toThrow(/86400/)
  })
})

describe('removeAsset', () => {
  test('returns the uri and compacts play_order', () => {
    const doc = docWith(['a', 'b', 'c'])
    patchAsset(doc, 'b', { uri: '/Anthias-Web/media/b.png' })

    const uri = removeAsset(doc, 'b')

    expect(uri).toBe('/Anthias-Web/media/b.png')
    expect(order(doc)).toEqual([
      ['a', 0],
      ['c', 1],
    ])
  })

  test('is a no-op for an unknown asset', () => {
    const doc = docWith(['a'])
    expect(removeAsset(doc, 'nope')).toBeNull()
    expect(doc.assets).toHaveLength(1)
  })
})

describe('reorderAssets', () => {
  test('applies the given order', () => {
    const doc = docWith(['a', 'b', 'c'])
    reorderAssets(doc, ['c', 'a', 'b'])

    expect(order(doc)).toEqual([
      ['c', 0],
      ['a', 1],
      ['b', 2],
    ])
  })

  test('keeps assets missing from a stale payload', () => {
    const doc = docWith(['a', 'b', 'c'])
    reorderAssets(doc, ['c', 'a'])

    expect(order(doc)).toEqual([
      ['c', 0],
      ['a', 1],
      ['b', 2],
    ])
  })

  test('ignores ids that no longer exist', () => {
    const doc = docWith(['a', 'b'])
    reorderAssets(doc, ['ghost', 'b', 'a'])

    expect(order(doc)).toEqual([
      ['b', 0],
      ['a', 1],
    ])
  })
})

describe('compactPlayOrder', () => {
  test('renumbers gaps left by direct edits', () => {
    const doc = docWith(['a', 'b'])
    doc.assets[0]!.play_order = 40
    doc.assets[1]!.play_order = 7

    compactPlayOrder(doc)

    expect(order(doc)).toEqual([
      ['b', 0],
      ['a', 1],
    ])
  })
})

describe('updateSettings', () => {
  test('merges and returns the new settings', () => {
    const doc = createDocument()
    const settings = updateSettings(doc, { player_name: 'Lobby' })

    expect(settings.player_name).toBe('Lobby')
    expect(doc.settings.default_duration).toBe(10)
  })

  test('rejects nonsense values', () => {
    const doc = createDocument()

    expect(() => updateSettings(doc, { default_duration: 0 })).toThrow(
      ValidationError,
    )
    expect(() => updateSettings(doc, { screen_rotation: 45 })).toThrow(
      /0, 90, 180 or 270/,
    )
    expect(doc.settings.default_duration).toBe(10)
  })
})

describe('error log', () => {
  test('caps at MAX_ERRORS, dropping the oldest', () => {
    const doc = createDocument()
    for (let index = 0; index < MAX_ERRORS + 20; index += 1) {
      appendError(doc, {
        at: index,
        asset_id: null,
        kind: 'unknown',
        message: `boom ${index}`,
      })
    }

    expect(doc.errors).toHaveLength(MAX_ERRORS)
    expect(doc.errors[0]?.message).toBe('boom 20')

    clearErrors(doc)
    expect(doc.errors).toHaveLength(0)
  })
})

describe('normalisePlayDays', () => {
  test('sorts, dedupes and falls back to every day', () => {
    expect(normalisePlayDays([5, 1, 5])).toEqual([1, 5])
    expect(normalisePlayDays([])).toEqual([1, 2, 3, 4, 5, 6, 7])
  })
})

describe('time window validation', () => {
  test('rejects an unparseable time', () => {
    const doc = docWith(['a'])

    expect(() =>
      patchAsset(doc, 'a', {
        play_time_from: 'banana',
        play_time_to: '17:00:00',
      }),
    ).toThrow(/valid time of day/)
    expect(() =>
      patchAsset(doc, 'a', {
        play_time_from: '09:00:00',
        play_time_to: '25:00:00',
      }),
    ).toThrow(/valid time of day/)
  })

  test('accepts HH:mm and HH:mm:ss', () => {
    const doc = docWith(['a'])

    expect(() =>
      patchAsset(doc, 'a', { play_time_from: '09:00', play_time_to: '17:00' }),
    ).not.toThrow()
    expect(() =>
      patchAsset(doc, 'a', {
        play_time_from: '22:00:00',
        play_time_to: '06:00:00',
      }),
    ).not.toThrow()
  })
})
