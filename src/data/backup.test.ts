import { describe, expect, test } from 'bun:test'

import { Zip, ZipPassThrough } from 'fflate'

import {
  BackupError,
  backupFileName,
  exportBackup,
  isAllowedEntry,
  readBackup,
} from './backup.ts'
import { Library } from './library.ts'
import { MemoryVfs } from './memoryVfs.ts'
import { DocumentStore } from './store.ts'
import { MEDIA_PREFIX } from '../platform/paths.ts'
import { createDocument } from './types.ts'

async function library(): Promise<{ lib: Library; vfs: MemoryVfs }> {
  const vfs = new MemoryVfs()
  const store = await DocumentStore.open(vfs)
  return { lib: new Library(store, vfs), vfs }
}

describe('isAllowedEntry', () => {
  test('accepts the two shapes the exporter writes', () => {
    expect(isAllowedEntry('db.json')).toBe(true)
    expect(isAllowedEntry('media/abc.png')).toBe(true)
  })

  test('rejects path traversal and nesting', () => {
    // Zip slip: an archive can name its entries anything.
    expect(isAllowedEntry('media/../db.json')).toBe(false)
    expect(isAllowedEntry('../db.json')).toBe(false)
    expect(isAllowedEntry('/etc/passwd')).toBe(false)
    expect(isAllowedEntry('media/nested/file.png')).toBe(false)
    expect(isAllowedEntry('media/..')).toBe(false)
    expect(isAllowedEntry('media\\evil.png')).toBe(false)
    expect(isAllowedEntry('secrets.json')).toBe(false)
  })
})

describe('backupFileName', () => {
  test('includes the player name and date', () => {
    const date = new Date(2026, 7, 13)
    expect(backupFileName('Lobby Screen', date)).toBe(
      'anthias-web-lobby-screen-2026-08-13.zip',
    )
    expect(backupFileName('', date)).toBe('anthias-web-backup-2026-08-13.zip')
  })
})

describe('backup round trip', () => {
  test('restores assets, settings and media', async () => {
    const source = await library()
    await source.vfs.writeFile('media/poster.png', new Blob(['pixels']))
    await source.lib.create({
      name: 'Poster',
      uri: '/Anthias-Web/media/poster.png',
      mimetype: 'image/png',
      duration: 15,
    })
    await source.lib.saveSettings({ player_name: 'Lobby', shuffle_playlist: true })

    const archive = await source.lib.exportBackup()
    expect(archive.size).toBeGreaterThan(0)

    // A different device: empty document, empty media directory.
    const target = await library()
    const result = await target.lib.restoreBackup(archive)

    expect(result.mediaFiles).toBe(1)
    expect(target.lib.assets().map((asset) => asset.name)).toEqual(['Poster'])
    expect(target.lib.settings().player_name).toBe('Lobby')
    expect(target.lib.settings().shuffle_playlist).toBe(true)
    expect(await target.vfs.readText('media/poster.png')).toBe('pixels')
  })

  test('media survives byte for byte', async () => {
    const source = await library()
    const bytes = new Uint8Array(5000)
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = index % 256
    }
    await source.vfs.writeFile('media/clip.mp4', new Blob([bytes]))
    await source.lib.create({ uri: '/Anthias-Web/media/clip.mp4' })

    const archive = await source.lib.exportBackup()
    const target = await library()
    await target.lib.restoreBackup(archive)

    const restored = await target.vfs.readFile('media/clip.mp4')
    expect(new Uint8Array(await restored!.arrayBuffer())).toEqual(bytes)
  })

  test('restore replaces the previous library and sweeps its media', async () => {
    const source = await library()
    await source.vfs.writeFile('media/new.png', new Blob(['new']))
    await source.lib.create({ name: 'New', uri: '/Anthias-Web/media/new.png' })
    const archive = await source.lib.exportBackup()

    const target = await library()
    await target.vfs.writeFile('media/old.png', new Blob(['old']))
    await target.lib.create({ name: 'Old', uri: '/Anthias-Web/media/old.png' })

    await target.lib.restoreBackup(archive)

    expect(target.lib.assets().map((asset) => asset.name)).toEqual(['New'])
    expect(await target.vfs.exists('media/old.png')).toBe(false)
    expect(await target.vfs.exists('media/new.png')).toBe(true)
  })

  test('an empty library round-trips', async () => {
    const source = await library()
    const archive = await source.lib.exportBackup()

    const target = await library()
    const result = await target.lib.restoreBackup(archive)

    expect(result.mediaFiles).toBe(0)
    expect(target.lib.assets()).toEqual([])
  })
})

describe('restore across base paths', () => {
  test('rewrites media URIs to the current base', async () => {
    // The documented migration: back up on one origin, restore on
    // another. The archive's URIs carry the old base path, which the
    // new service worker scope would never intercept.
    const source = await library()
    await source.vfs.writeFile('media/poster.png', new Blob(['pixels']))
    await source.lib.create({
      name: 'Poster',
      uri: '/some-other-base/media/poster.png',
      mimetype: 'image/png',
    })
    const archive = await source.lib.exportBackup()

    const target = await library()
    await target.lib.restoreBackup(archive)

    const uri = target.lib.assets()[0]?.uri ?? ''
    expect(uri).toBe(`${MEDIA_PREFIX}poster.png`)
    expect(await target.vfs.exists('media/poster.png')).toBe(true)
  })

  test('leaves remote URLs alone', async () => {
    const source = await library()
    await source.lib.create({ uri: 'https://example.com/page' })
    const archive = await source.lib.exportBackup()

    const target = await library()
    await target.lib.restoreBackup(archive)

    expect(target.lib.assets()[0]?.uri).toBe('https://example.com/page')
  })
})

describe('restore validation', () => {
  test('rejects an archive with no document', async () => {
    const vfs = new MemoryVfs()
    await vfs.writeFile('media/only.png', new Blob(['x']))
    const archive = await exportBackupWithout(vfs)

    await expect(readBackup(new MemoryVfs(), archive)).rejects.toThrow(
      BackupError,
    )
  })

  test('rejects a document that is not a valid one', async () => {
    const vfs = new MemoryVfs()
    const archive = await exportBackup(
      vfs,
      { notADocument: true } as unknown as ReturnType<typeof createDocument>,
    )

    await expect(readBackup(new MemoryVfs(), archive)).rejects.toThrow(
      /not valid/,
    )
  })

  test('rejects something that is not a zip at all', async () => {
    const archive = new Blob(['this is not a zip file'])

    await expect(readBackup(new MemoryVfs(), archive)).rejects.toThrow()
  })
})

/** An archive with media but no db.json, which the exporter never
 * produces but a hand-made file could. */
async function exportBackupWithout(vfs: MemoryVfs): Promise<Blob> {
  const names = await vfs.list('media')
  const chunks: Uint8Array[] = []

  await new Promise<void>((resolve, reject) => {
    const zip = new Zip((err, data, final) => {
      if (err) {
        reject(err)
        return
      }
      chunks.push(data)
      if (final) resolve()
    })

    void (async () => {
      for (const name of names) {
        const file = await vfs.readFile(`media/${name}`)
        if (!file) continue
        const entry = new ZipPassThrough(`media/${name}`)
        zip.add(entry)
        entry.push(new Uint8Array(await file.arrayBuffer()), true)
      }
      zip.end()
    })()
  })

  return new Blob(chunks as BlobPart[], { type: 'application/zip' })
}
