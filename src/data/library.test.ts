import { describe, expect, test } from 'bun:test'

import { loadDocument } from './document.ts'
import { mediaFileName, orphanNames } from './gc.ts'
import { Library } from './library.ts'
import { MemoryVfs } from './memoryVfs.ts'
import { DocumentStore } from './store.ts'
import { createAsset } from './types.ts'

async function library(): Promise<{ lib: Library; vfs: MemoryVfs }> {
  const vfs = new MemoryVfs()
  const store = await DocumentStore.open(vfs)
  return { lib: new Library(store, vfs), vfs }
}

describe('Library persistence', () => {
  test('a created asset survives a reload from disk', async () => {
    const { lib, vfs } = await library()
    await lib.create({ name: 'poster' })

    const { doc } = await loadDocument(vfs)

    expect(doc.assets.map((asset) => asset.name)).toEqual(['poster'])
    expect(doc.revision).toBe(1)
  })

  test('every write bumps the revision', async () => {
    const { lib, vfs } = await library()
    const asset = await lib.create({ name: 'a' })
    await lib.update(asset.asset_id, { name: 'b' })

    const { doc } = await loadDocument(vfs)

    expect(doc.revision).toBe(2)
    expect(doc.assets[0]?.name).toBe('b')
  })

  test('a rejected write leaves the document untouched', async () => {
    const { lib, vfs } = await library()
    const asset = await lib.create({ name: 'a' })

    await expect(
      lib.update(asset.asset_id, { play_time_from: '09:00:00' }),
    ).rejects.toThrow(/both ends/)

    const { doc } = await loadDocument(vfs)
    expect(doc.revision).toBe(1)
    expect(doc.assets[0]?.play_time_from).toBeNull()
  })
})

describe('Library remove', () => {
  test('deletes the backing media file', async () => {
    const { lib, vfs } = await library()
    await vfs.writeFile('media/abc.png', new Blob(['x']))
    const asset = await lib.create({
      asset_id: 'abc',
      uri: '/Anthias-Web/media/abc.png',
    })

    await lib.remove(asset.asset_id)

    expect(await vfs.exists('media/abc.png')).toBe(false)
    expect(lib.assets()).toHaveLength(0)
  })

  test('leaves remote assets alone', async () => {
    const { lib } = await library()
    const asset = await lib.create({ uri: 'https://example.com/' })

    await lib.remove(asset.asset_id)

    expect(lib.assets()).toHaveLength(0)
  })
})

describe('Library ordering', () => {
  test('reorder renumbers play_order', async () => {
    const { lib } = await library()
    const a = await lib.create({ name: 'a' })
    const b = await lib.create({ name: 'b' })
    const c = await lib.create({ name: 'c' })

    await lib.reorder([c.asset_id, a.asset_id, b.asset_id])

    expect(lib.assets().map((asset) => asset.name)).toEqual(['c', 'a', 'b'])
    expect(lib.assets().map((asset) => asset.play_order)).toEqual([0, 1, 2])
  })
})

describe('Library settings and errors', () => {
  test('settings round-trip', async () => {
    const { lib } = await library()
    await lib.saveSettings({ player_name: 'Lobby', screen_rotation: 90 })

    expect(lib.settings().player_name).toBe('Lobby')
    expect(lib.settings().screen_rotation).toBe(90)
  })

  test('errors append and clear', async () => {
    const { lib } = await library()
    await lib.logError({
      at: 1,
      asset_id: null,
      kind: 'stall',
      message: 'stalled',
    })

    expect(lib.errors()).toHaveLength(1)

    await lib.clearErrors()
    expect(lib.errors()).toHaveLength(0)
  })
})

describe('orphan sweep', () => {
  test('removes files no asset references', async () => {
    const { lib, vfs } = await library()
    await vfs.writeFile('media/kept.png', new Blob(['x']))
    await vfs.writeFile('media/orphan.png', new Blob(['x']))
    await lib.create({ uri: '/Anthias-Web/media/kept.png' })

    const removed = await lib.sweepOrphans()

    expect(removed).toEqual(['orphan.png'])
    expect(await vfs.exists('media/kept.png')).toBe(true)
    expect(await vfs.exists('media/orphan.png')).toBe(false)
  })

  test('orphanNames ignores remote assets', () => {
    const assets = [
      createAsset({ uri: 'https://example.com/media/kept.png' }),
      createAsset({ uri: '/Anthias-Web/media/kept.png' }),
    ]

    expect(orphanNames(['kept.png', 'gone.png'], assets)).toEqual(['gone.png'])
  })

  test('mediaFileName only matches local media paths', () => {
    expect(mediaFileName('/Anthias-Web/media/a.png')).toBe('a.png')
    expect(mediaFileName('/media/a.png')).toBe('a.png')
    expect(mediaFileName('https://example.com/media/a.png')).toBeNull()
    expect(mediaFileName('/Anthias-Web/media/nested/a.png')).toBeNull()
    expect(mediaFileName(null)).toBeNull()
  })
})

describe('duplicate detection', () => {
  test('finds assets sharing a checksum', async () => {
    const { lib } = await library()
    await lib.create({ name: 'one', checksum: 'abc' })
    await lib.create({ name: 'two', checksum: 'abc' })
    await lib.create({ name: 'three', checksum: 'def' })

    expect(lib.duplicatesOf('abc').map((asset) => asset.name)).toEqual([
      'one',
      'two',
    ])
    expect(lib.duplicatesOf(null)).toEqual([])
  })
})
