// Persisting the debug log.
//
// Written to its own file in origin-private storage, not into the
// document that holds the assets and settings: that file is rewritten
// atomically on every change and backed up wholesale, and a log has no
// business in either.
//
// New lines are appended, so a write costs the length of what was
// logged rather than the length of the history. That is what lets the
// file hold far more than the in-memory buffer without wearing out the
// flash on a device that runs for months. It is trimmed back to its
// newest half whenever it crosses the size cap, so it still can't grow
// without bound.

import {
  MAX_ENTRIES,
  formatLog,
  getLogEntries,
  parseLog,
  primeLog,
  setLogSink,
  type LogEntry,
} from '../lib/log.ts'
import { OpfsVfs, type Vfs } from './vfs.ts'

export const LOG_PATH = 'debug.log'

/** Long enough that a burst of entries costs one write, short enough
 * that a crash loses at most a couple of seconds of history. */
const FLUSH_DELAY_MS = 2000

/** Roughly a hundred thousand lines: weeks of history at signage rates,
 * and small enough to download over a slow link and open in an editor.
 * Storage on the smallest ChromeOS device is measured in gigabytes. */
export const MAX_FILE_BYTES = 8 * 1024 * 1024

/** Trimming to half rather than to the cap means it happens once per
 * several megabytes logged, not on every write once the cap is met. */
const KEEP_FRACTION = 0.5

/** Drops the oldest text, cutting at a line boundary so the file never
 * starts mid-entry. Exported for the tests. */
export function trimToTail(text: string, maxBytes: number): string {
  if (text.length <= maxBytes) return text

  const tail = text.slice(text.length - maxBytes)
  const boundary = tail.indexOf('\n')
  return boundary === -1 ? tail : tail.slice(boundary + 1)
}

export class LogFile {
  #vfs: Vfs
  #maxBytes: number
  #timer: ReturnType<typeof setTimeout> | null = null
  #queue: LogEntry[] = []
  #writing: Promise<void> = Promise.resolve()
  /** The newest entry known to be on disk, held by identity rather than
   * by timestamp: entries logged in the same millisecond are common at
   * startup, and comparing times would drop them. */
  #lastWritten: LogEntry | null = null
  #loading: Promise<void> | null = null

  constructor(vfs: Vfs = new OpfsVfs(), maxBytes: number = MAX_FILE_BYTES) {
    this.#vfs = vfs
    this.#maxBytes = maxBytes
  }

  /** Loads the tail of the previous session's log into the buffer and
   * starts persisting new entries. Safe to call more than once: in
   * development React mounts effects twice, and the two calls overlap,
   * so the load is shared rather than repeated. Priming twice would put
   * the previous session's history into the file a second time. */
  async start(): Promise<void> {
    this.#loading ??= this.#prime()
    await this.#loading

    setLogSink({
      append: (entries) => this.#schedule(entries),
      clear: () => this.#clear(),
    })

    // Reading the file is asynchronous, and logging is switched on
    // before it finishes so that startup gets recorded. Those entries
    // predate the sink, so they have to be picked up from the buffer or
    // the file would begin after the interesting part.
    this.#schedule(this.#unwritten())
  }

  async #prime(): Promise<void> {
    try {
      const text = await this.#vfs.readText(LOG_PATH)
      if (!text) return

      // Only the tail is parsed: the file can hold far more than the
      // buffer, and turning all of it into objects at startup would cost
      // time on the one path that has to be fast.
      const lines = text.split('\n')
      const previous = parseLog(lines.slice(-MAX_ENTRIES).join('\n'))
      primeLog(previous)
      // The last primed entry is now in the buffer, and is on disk by
      // definition: everything after it is what needs writing.
      this.#lastWritten = previous.at(-1) ?? null
    } catch {
      // An unreadable log is not a reason to stop logging.
    }
  }

  stop(): void {
    setLogSink(null)
    if (this.#timer !== null) clearTimeout(this.#timer)
    this.#timer = null
    this.#queue = []
  }

  async read(): Promise<string> {
    try {
      return (await this.#vfs.readText(LOG_PATH)) ?? ''
    } catch {
      return ''
    }
  }

  async remove(): Promise<void> {
    await this.#vfs.remove(LOG_PATH)
  }

  /** Resolves once everything queued has been written. For the tests,
   * and for Download to show what has just happened. */
  async flush(): Promise<void> {
    if (this.#timer !== null) {
      clearTimeout(this.#timer)
      this.#timer = null
      this.#write()
    }
    await this.#writing
  }

  /** Buffer entries that came after the last one accounted for. */
  #unwritten(): LogEntry[] {
    const all = getLogEntries()
    if (!this.#lastWritten) return all

    const index = all.lastIndexOf(this.#lastWritten)
    // Gone from the buffer means it has rolled over entirely, which in
    // the window before the sink is installed cannot happen. Writing
    // everything again would duplicate the history, so write nothing.
    return index === -1 ? [] : all.slice(index + 1)
  }

  #schedule(entries: LogEntry[]): void {
    if (!entries.length) return

    this.#queue.push(...entries)
    this.#lastWritten = entries.at(-1) ?? this.#lastWritten
    if (this.#timer !== null) return

    this.#timer = setTimeout(() => {
      this.#timer = null
      this.#write()
    }, FLUSH_DELAY_MS)
  }

  #clear(): void {
    this.#queue = []
    this.#lastWritten = null
    if (this.#timer !== null) clearTimeout(this.#timer)
    this.#timer = null
    this.#enqueue(() => this.#vfs.remove(LOG_PATH))
  }

  #write(): void {
    const pending = this.#queue
    if (!pending.length) return
    this.#queue = []
    this.#enqueue(() => this.#append(pending))
  }

  /** Writes run one at a time: appending reads the file's length first,
   * so two overlapping appends would target the same offset. */
  #enqueue(task: () => Promise<void>): void {
    this.#writing = this.#writing.then(task).catch(() => {
      // Out of space, or storage evicted. The in-memory log carries on.
    })
  }

  async #append(entries: LogEntry[]): Promise<void> {
    await this.#vfs.appendText(LOG_PATH, `${formatLog(entries)}\n`)

    const file = await this.#vfs.readFile(LOG_PATH)
    if (!file || file.size <= this.#maxBytes) return
    await this.#vfs.writeText(
      LOG_PATH,
      trimToTail(await file.text(), this.#maxBytes * KEEP_FRACTION),
    )
  }
}
