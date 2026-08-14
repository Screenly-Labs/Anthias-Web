// Backup and restore: a zip of the OPFS tree.
//
// The archive is exactly what the app reads at boot, so restore is an
// unzip rather than an import format that has to be kept in sync with
// the document shape:
//
//   db.json          the document
//   media/<file>     one entry per uploaded asset
//
// Both directions stream through fflate. Media is stored uncompressed
// (it is already PNG/JPEG/MP4, so deflate costs CPU for nothing) while
// db.json is deflated, which matters on a playlist with hundreds of
// entries.

import {
  Unzip,
  UnzipInflate,
  Zip,
  ZipDeflate,
  ZipPassThrough,
} from 'fflate'

import { parseDocument } from './document.ts'
import { MEDIA_DIR } from '../platform/paths.ts'
import type { AnthiasDb } from './types.ts'
import type { Vfs } from './vfs.ts'

export const DOCUMENT_ENTRY = 'db.json'

export class BackupError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BackupError'
  }
}

/** Entry names accepted on restore.
 *
 * A zip can name its entries anything, including `../../etc/passwd` or
 * an absolute path (zip slip). OPFS confines writes to the origin
 * directory, so the blast radius is small, but a `..` entry could still
 * overwrite `db.json` from inside `media/`. Only the two shapes the
 * exporter produces are allowed through. */
export function isAllowedEntry(name: string): boolean {
  if (name === DOCUMENT_ENTRY) return true
  if (!name.startsWith(`${MEDIA_DIR}/`)) return false

  const file = name.slice(MEDIA_DIR.length + 1)
  if (!file || file.includes('/') || file.includes('\\')) return false
  return file !== '.' && file !== '..'
}

export function backupFileName(playerName: string, now: Date): string {
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
  const slug = playerName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return slug
    ? `anthias-web-${slug}-${stamp}.zip`
    : `anthias-web-backup-${stamp}.zip`
}

export type ExportProgress = (done: number, total: number) => void

export async function exportBackup(
  vfs: Vfs,
  doc: AnthiasDb,
  onProgress?: ExportProgress,
): Promise<Blob> {
  const chunks: Uint8Array[] = []

  const finished = new Promise<void>((resolve, reject) => {
    const zip = new Zip((err, data, final) => {
      if (err) {
        reject(new BackupError(`Could not write the archive: ${err.message}`))
        return
      }
      chunks.push(data)
      if (final) resolve()
    })

    void (async () => {
      try {
        const document = new ZipDeflate(DOCUMENT_ENTRY, { level: 6 })
        zip.add(document)
        document.push(
          new TextEncoder().encode(JSON.stringify(doc, null, 2)),
          true,
        )

        const names = await vfs.list(MEDIA_DIR)
        for (const [index, name] of names.entries()) {
          const file = await vfs.readFile(`${MEDIA_DIR}/${name}`)
          if (!file) continue

          // Stored, not deflated: these are already compressed formats.
          const entry = new ZipPassThrough(`${MEDIA_DIR}/${name}`)
          zip.add(entry)
          await pump(file, entry)
          onProgress?.(index + 1, names.length)
        }

        zip.end()
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })()
  })

  await finished
  return new Blob(chunks as BlobPart[], { type: 'application/zip' })
}

/** Streams a file into a zip entry so a large video is never held in
 * memory in one piece. */
async function pump(file: File, entry: ZipPassThrough): Promise<void> {
  const reader = file.stream().getReader()
  let previous: Uint8Array | null = null

  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    if (previous) entry.push(previous, false)
    previous = value
  }

  // fflate needs to know which chunk is the last one.
  entry.push(previous ?? new Uint8Array(0), true)
}

export type RestoreResult = {
  doc: AnthiasDb
  mediaFiles: number
  skipped: string[]
}

/** Reads and validates an archive, writing its media into OPFS. The
 * document is returned rather than applied, so the caller decides when
 * to swap it in; nothing is destroyed if validation fails. */
export async function readBackup(
  vfs: Vfs,
  archive: Blob,
): Promise<RestoreResult> {
  const pending: Array<Promise<void>> = []
  const skipped: string[] = []
  let documentText: string | null = null
  let mediaFiles = 0

  await new Promise<void>((resolve, reject) => {
    const unzip = new Unzip()
    unzip.register(UnzipInflate)

    unzip.onfile = (file) => {
      if (!isAllowedEntry(file.name)) {
        skipped.push(file.name)
        return
      }

      const parts: Uint8Array[] = []
      file.ondata = (err, data, final) => {
        if (err) {
          reject(new BackupError(`Corrupt archive: ${err.message}`))
          return
        }
        parts.push(data)
        if (!final) return

        if (file.name === DOCUMENT_ENTRY) {
          documentText = new TextDecoder().decode(concat(parts))
          return
        }

        mediaFiles += 1
        pending.push(
          vfs.writeFile(file.name, new Blob(parts as BlobPart[])),
        )
      }
      file.start()
    }

    void (async () => {
      try {
        const reader = archive.stream().getReader()
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          unzip.push(value, false)
        }
        unzip.push(new Uint8Array(0), true)
        resolve()
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })()
  })

  await Promise.all(pending)

  if (documentText === null) {
    throw new BackupError(`The archive has no ${DOCUMENT_ENTRY}.`)
  }

  const doc = parseDocument(documentText)
  if (!doc) {
    throw new BackupError(`The ${DOCUMENT_ENTRY} in the archive is not valid.`)
  }

  return { doc, mediaFiles, skipped }
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}
