import { describe, expect, test } from 'bun:test'

import {
  BAK_PATH,
  DB_PATH,
  TMP_PATH,
  loadDocument,
  parseDocument,
  saveDocument,
} from './document.ts'
import { MemoryVfs, SimulatedCrash } from './memoryVfs.ts'
import { createAsset, createDocument, type AnthiasDb } from './types.ts'

function docWith(names: string[], revision: number): AnthiasDb {
  return {
    ...createDocument(),
    revision,
    assets: names.map((name, index) =>
      createAsset({ name, play_order: index }),
    ),
  }
}

function names(doc: AnthiasDb): string[] {
  return doc.assets.map((asset) => asset.name ?? '')
}

describe('loadDocument', () => {
  test('returns a fresh document on an empty filesystem', async () => {
    const vfs = new MemoryVfs()
    const { doc, source } = await loadDocument(vfs)

    expect(source).toBe('fresh')
    expect(doc.assets).toEqual([])
    expect(doc.settings.default_duration).toBe(10)
  })

  test('round-trips a saved document', async () => {
    const vfs = new MemoryVfs()
    await saveDocument(vfs, docWith(['one', 'two'], 3))

    const { doc, source } = await loadDocument(vfs)

    expect(source).toBe('primary')
    expect(doc.revision).toBe(3)
    expect(names(doc)).toEqual(['one', 'two'])
  })

  test('drops a stale tmp left by an uncommitted write', async () => {
    const vfs = new MemoryVfs()
    await saveDocument(vfs, docWith(['committed'], 1))
    await vfs.writeText(TMP_PATH, JSON.stringify(docWith(['orphan'], 2)))

    const { doc, source } = await loadDocument(vfs)

    expect(source).toBe('primary')
    expect(names(doc)).toEqual(['committed'])
    expect(await vfs.exists(TMP_PATH)).toBe(false)
  })

  test('falls back to the backup when the primary is corrupt', async () => {
    const vfs = new MemoryVfs()
    await saveDocument(vfs, docWith(['old'], 1))
    await saveDocument(vfs, docWith(['new'], 2))
    await vfs.writeText(DB_PATH, '{ this is not json')

    const { doc, source } = await loadDocument(vfs)

    expect(source).toBe('backup')
    expect(names(doc)).toEqual(['old'])
    // The repair leaves a readable primary behind for the next boot.
    expect(parseDocument((await vfs.readText(DB_PATH)) ?? '')).not.toBeNull()
  })

  test('ignores a truncated tmp and keeps the primary', async () => {
    const vfs = new MemoryVfs()
    await saveDocument(vfs, docWith(['committed'], 1))
    vfs.truncateNextWrite = true
    await vfs.writeText(TMP_PATH, JSON.stringify(docWith(['half'], 2)))

    const { doc, source } = await loadDocument(vfs)

    expect(source).toBe('primary')
    expect(names(doc)).toEqual(['committed'])
  })
})

describe('saveDocument under simulated power loss', () => {
  // Every interruption point in the write sequence has to leave the
  // device with a complete document: either the previous one or the new
  // one, never a partial or unparseable file.
  for (let crashAfter = 0; crashAfter <= 5; crashAfter += 1) {
    test(`crash after ${crashAfter} operation(s) still boots`, async () => {
      const vfs = new MemoryVfs()
      await saveDocument(vfs, docWith(['before'], 1))

      vfs.ops = 0
      vfs.crashAfter = crashAfter
      let crashed = false
      try {
        await saveDocument(vfs, docWith(['after'], 2))
      } catch (err) {
        crashed = true
        expect(err).toBeInstanceOf(SimulatedCrash)
      }

      vfs.crashAfter = null
      const { doc, source } = await loadDocument(vfs)

      expect(names(doc)).toBeOneOf([['before'], ['after']])
      expect(doc.assets).toHaveLength(1)
      expect(source).not.toBe('fresh')
      if (!crashed) expect(names(doc)).toEqual(['after'])
    })
  }

  test('a crash during the very first save leaves a bootable device', async () => {
    const vfs = new MemoryVfs()
    vfs.crashAfter = 1

    try {
      await saveDocument(vfs, docWith(['first'], 1))
    } catch (err) {
      expect(err).toBeInstanceOf(SimulatedCrash)
    }

    vfs.crashAfter = null
    const { doc } = await loadDocument(vfs)

    expect(doc.version).toBe(1)
    expect(names(doc)).toBeOneOf([[], ['first']])
  })
})

describe('parseDocument', () => {
  test('rejects junk', () => {
    expect(parseDocument('')).toBeNull()
    expect(parseDocument('null')).toBeNull()
    expect(parseDocument('{}')).toBeNull()
    expect(parseDocument('{"version":1}')).toBeNull()
  })

  test('fills in settings added by a newer build', () => {
    const doc = parseDocument(
      JSON.stringify({ version: 1, revision: 1, assets: [], settings: {} }),
    )

    expect(doc?.settings.date_format).toBe('mm/dd/yyyy')
    expect(doc?.settings.manage_pin).toBeNull()
  })

  test('caps the error log', () => {
    const errors = Array.from({ length: 500 }, (_unused, index) => ({
      at: index,
      asset_id: null,
      kind: 'unknown' as const,
      message: `boom ${index}`,
    }))
    const doc = parseDocument(
      JSON.stringify({ version: 1, revision: 1, assets: [], errors }),
    )

    expect(doc?.errors).toHaveLength(200)
    expect(doc?.errors.at(-1)?.message).toBe('boom 499')
  })
})

describe('backup file', () => {
  test('holds the previous document after a second save', async () => {
    const vfs = new MemoryVfs()
    await saveDocument(vfs, docWith(['first'], 1))
    await saveDocument(vfs, docWith(['second'], 2))

    const backup = parseDocument((await vfs.readText(BAK_PATH)) ?? '')

    expect(backup && names(backup)).toEqual(['first'])
  })
})
