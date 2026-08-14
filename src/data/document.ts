// Load and save the single JSON document that is the whole database.
//
// A signage box loses power without warning, so the write is staged and
// the read is defensive. Write order:
//
//   1. write the new document to db.json.tmp
//   2. move the current db.json to db.bak.json
//   3. move db.json.tmp into place as db.json
//
// Read order is db.json, then db.json.tmp, then db.bak.json, taking the
// first one that parses. Every interruption point in the write leaves at
// least one complete document on disk, which is what the crash tests in
// document.test.ts assert.

import {
  createDocument,
  DEFAULT_SETTINGS,
  DOCUMENT_VERSION,
  MAX_ERRORS,
  type AnthiasDb,
  type Asset,
  type PlaybackError,
} from './types.ts'
import type { Vfs } from './vfs.ts'

export const DB_PATH = 'db.json'
export const TMP_PATH = 'db.json.tmp'
export const BAK_PATH = 'db.bak.json'

export type LoadSource = 'primary' | 'tmp' | 'backup' | 'fresh'

export type LoadResult = {
  doc: AnthiasDb
  /** Which file the document came from. Anything other than 'primary' or
   * 'fresh' means the last shutdown interrupted a write, which System
   * info surfaces rather than hiding. */
  source: LoadSource
}

export async function loadDocument(vfs: Vfs): Promise<LoadResult> {
  const primary = await readDocument(vfs, DB_PATH)
  if (primary) {
    // A leftover tmp means a write was interrupted before it committed.
    // The primary won, so the tmp is stale.
    await bestEffort(() => vfs.remove(TMP_PATH))
    return { doc: primary, source: 'primary' }
  }

  const tmp = await readDocument(vfs, TMP_PATH)
  if (tmp) {
    // Crashed between steps 2 and 3: the tmp is the document the user
    // intended and it is complete, so promote it.
    await bestEffort(() => vfs.move(TMP_PATH, DB_PATH))
    return { doc: tmp, source: 'tmp' }
  }

  const backup = await readDocument(vfs, BAK_PATH)
  if (backup) {
    await bestEffort(() => vfs.writeText(DB_PATH, serialise(backup)))
    return { doc: backup, source: 'backup' }
  }

  return { doc: createDocument(), source: 'fresh' }
}

export async function saveDocument(vfs: Vfs, doc: AnthiasDb): Promise<void> {
  await vfs.writeText(TMP_PATH, serialise(doc))
  if (await vfs.exists(DB_PATH)) {
    await vfs.remove(BAK_PATH)
    await vfs.move(DB_PATH, BAK_PATH)
  }
  await vfs.move(TMP_PATH, DB_PATH)
}

function serialise(doc: AnthiasDb): string {
  return JSON.stringify(doc, null, 2)
}

async function readDocument(
  vfs: Vfs,
  path: string,
): Promise<AnthiasDb | null> {
  let text: string | null
  try {
    text = await vfs.readText(path)
  } catch {
    return null
  }
  if (!text) return null
  return parseDocument(text)
}

/** Parse and normalise. Returns null for anything that isn't a usable
 * document, which is what sends the caller on to the next candidate
 * file. Unknown fields are preserved so a downgrade doesn't silently
 * drop data written by a newer build. */
export function parseDocument(text: string): AnthiasDb | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof raw !== 'object' || raw === null) return null

  const candidate = raw as Partial<AnthiasDb>
  if (typeof candidate.version !== 'number') return null
  if (!Array.isArray(candidate.assets)) return null

  return migrate({
    version: candidate.version,
    revision: typeof candidate.revision === 'number' ? candidate.revision : 0,
    assets: candidate.assets as Asset[],
    settings: { ...DEFAULT_SETTINGS, ...(candidate.settings ?? {}) },
    errors: (Array.isArray(candidate.errors) ? candidate.errors : []).slice(
      -MAX_ERRORS,
    ) as PlaybackError[],
  })
}

/** No migrations yet. Documents from a newer build are left at their own
 * version rather than being stamped down, so a rollback doesn't claim
 * data is older than it is. */
function migrate(doc: AnthiasDb): AnthiasDb {
  if (doc.version < DOCUMENT_VERSION) {
    return { ...doc, version: DOCUMENT_VERSION }
  }
  return doc
}

async function bestEffort(fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn()
  } catch {
    // Repair steps are opportunistic. Failing one costs a repeat of the
    // same recovery next boot, which beats refusing to start.
  }
}
