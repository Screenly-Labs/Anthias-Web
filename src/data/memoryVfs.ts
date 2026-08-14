// In-memory Vfs used by the tests. Its reason for existing is the crash
// simulation: `crashAfter` makes the Nth mutating operation throw before
// it happens, so document.ts can be replayed against every interruption
// point in its atomic-write sequence.

import type { Vfs } from './vfs.ts'

export class SimulatedCrash extends Error {
  constructor(op: string) {
    super(`Simulated power loss during ${op}`)
    this.name = 'SimulatedCrash'
  }
}

export class MemoryVfs implements Vfs {
  files = new Map<string, Blob>()
  ops = 0
  /** Throw on the Nth mutating operation (1-based). Null disables. */
  crashAfter: number | null = null
  /** Truncate the next writeText to half its length instead of failing
   * cleanly, for a filesystem that doesn't commit on close. */
  truncateNextWrite = false

  #mutate(op: string): void {
    this.ops += 1
    if (this.crashAfter !== null && this.ops > this.crashAfter) {
      throw new SimulatedCrash(op)
    }
  }

  async readText(path: string): Promise<string | null> {
    const blob = this.files.get(path)
    return blob ? await blob.text() : null
  }

  async writeText(path: string, text: string): Promise<void> {
    this.#mutate(`writeText(${path})`)
    const body = this.truncateNextWrite
      ? text.slice(0, Math.floor(text.length / 2))
      : text
    this.truncateNextWrite = false
    this.files.set(path, new Blob([body], { type: 'application/json' }))
  }

  async readFile(path: string): Promise<File | null> {
    const blob = this.files.get(path)
    if (!blob) return null
    const name = path.split('/').pop() ?? path
    return new File([blob], name, { type: blob.type })
  }

  async writeFile(path: string, data: Blob): Promise<void> {
    this.#mutate(`writeFile(${path})`)
    this.files.set(path, data)
  }

  async appendText(path: string, text: string): Promise<void> {
    this.#mutate(`appendText(${path})`)
    const existing = this.files.get(path)
    const previous = existing ? await existing.text() : ''
    this.files.set(path, new Blob([previous + text], { type: 'text/plain' }))
  }

  async move(from: string, to: string): Promise<void> {
    this.#mutate(`move(${from} -> ${to})`)
    const blob = this.files.get(from)
    if (!blob) throw new Error(`Cannot move missing file ${from}`)
    this.files.delete(from)
    this.files.set(to, blob)
  }

  async remove(path: string): Promise<void> {
    this.#mutate(`remove(${path})`)
    this.files.delete(path)
  }

  async exists(path: string): Promise<boolean> {
    return this.files.has(path)
  }

  async list(dir: string): Promise<string[]> {
    const prefix = dir.endsWith('/') ? dir : `${dir}/`
    const names = new Set<string>()
    for (const path of this.files.keys()) {
      if (!path.startsWith(prefix)) continue
      const rest = path.slice(prefix.length)
      const head = rest.split('/')[0]
      if (head) names.add(head)
    }
    return [...names]
  }
}
