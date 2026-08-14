// The in-memory copy of the document, and the only writer.
//
// Reads are synchronous off the cached object. Writes take a lock, bump
// `revision`, persist, then tell the other tabs so they can reload. The
// player watches `revision` to notice that its playlist is stale.

import { loadDocument, saveDocument, type LoadSource } from './document.ts'
import { withLock } from './lock.ts'
import type { AnthiasDb } from './types.ts'
import { OpfsVfs, type Vfs } from './vfs.ts'

const WRITE_LOCK = 'anthias-web.db'
const CHANNEL = 'anthias-web.db'

export type StoreListener = (doc: AnthiasDb) => void

export class DocumentStore {
  #vfs: Vfs
  #doc: AnthiasDb
  #listeners = new Set<StoreListener>()
  #channel: BroadcastChannel | null = null

  readonly source: LoadSource

  private constructor(vfs: Vfs, doc: AnthiasDb, source: LoadSource) {
    this.#vfs = vfs
    this.#doc = doc
    this.source = source

    if (typeof BroadcastChannel !== 'undefined') {
      this.#channel = new BroadcastChannel(CHANNEL)
      this.#channel.onmessage = (event: MessageEvent<{ revision: number }>) => {
        if (event.data?.revision === this.#doc.revision) return
        void this.reload()
      }
    }
  }

  static async open(vfs: Vfs = new OpfsVfs()): Promise<DocumentStore> {
    // Under the write lock: loadDocument performs repair (dropping a
    // stale tmp, promoting an orphaned one), and doing that while
    // another tab is mid-save would delete the file it is about to move
    // into place.
    const { doc, source } = await withLock(WRITE_LOCK, () => loadDocument(vfs))
    return new DocumentStore(vfs, doc, source)
  }

  get(): AnthiasDb {
    return this.#doc
  }

  get revision(): number {
    return this.#doc.revision
  }

  /** Apply a mutation to a copy of the document, persist it, and notify.
   * The draft is a deep clone, so a mutator that throws leaves the live
   * document untouched. */
  async update(mutate: (draft: AnthiasDb) => void): Promise<AnthiasDb> {
    return await withLock(WRITE_LOCK, async () => {
      const draft = structuredClone(this.#doc)
      mutate(draft)
      draft.revision = this.#doc.revision + 1

      await saveDocument(this.#vfs, draft)
      this.#doc = draft
      this.#channel?.postMessage({ revision: draft.revision })
      this.#emit()
      return draft
    })
  }

  /** Re-read from disk. Used when another tab reports a newer revision.
   * Takes the write lock for the same reason open() does. */
  async reload(): Promise<AnthiasDb> {
    const { doc } = await withLock(WRITE_LOCK, () => loadDocument(this.#vfs))
    this.#doc = doc
    this.#emit()
    return doc
  }

  subscribe(listener: StoreListener): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  close(): void {
    this.#channel?.close()
    this.#channel = null
    this.#listeners.clear()
  }

  #emit(): void {
    for (const listener of this.#listeners) listener(this.#doc)
  }
}
