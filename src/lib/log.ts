// The debug log.
//
// A signage device has no console anyone can reach: it is fullscreen on
// a wall, often with no keyboard, and DevTools needs a machine and a
// cable. So verbose logging goes to a ring buffer that System info
// renders live, mirrored to console.debug for whoever does have
// DevTools open, and persisted to a file so it survives the reload that
// usually follows the problem being investigated.
//
// The buffer is capped rather than unbounded, but generously: this is
// what someone reads after a fault, and a fault worth investigating is
// usually the end of a long chain. The file keeps more still (see
// logFile.ts), since new lines are appended rather than the whole thing
// being rewritten.

export type LogEntry = {
  at: number
  scope: string
  message: string
}

/** Entries held in memory for System info to render. Around a megabyte
 * at worst, which is nothing next to a single video frame. Older history
 * than this lives in the file and comes back with Download. */
export const MAX_ENTRIES = 5000

export type LogSink = {
  /** Called with new entries only, so the sink can append. */
  append: (entries: LogEntry[]) => void
  clear: () => void
}

let enabled = false
let entries: LogEntry[] = []
let sink: LogSink | null = null
const listeners = new Set<() => void>()

export function setDebugLogging(on: boolean): void {
  if (enabled === on) return
  enabled = on

  if (on) {
    debugLog('log', 'Debug logging on')
    return
  }
  entries = []
  emit()
  sink?.clear()
}

/** Where the buffer is persisted. Set by the app; left unset in tests
 * and anywhere without storage. */
export function setLogSink(next: LogSink | null): void {
  sink = next
}

/** Prepends a previous session's entries, so the file's history is
 * what System info shows after a reload.
 *
 * Prepended rather than assigned: reading the file is asynchronous, and
 * logging is switched on before it finishes so that startup itself gets
 * recorded. Anything logged in between has to survive. */
export function primeLog(previous: LogEntry[]): void {
  if (!previous.length) return
  entries = [...previous, ...entries].slice(-MAX_ENTRIES)
  emit()
}

export function debugLog(scope: string, message: string): void {
  if (!enabled) return

  const entry = { at: Date.now(), scope, message }
  entries = [...entries, entry].slice(-MAX_ENTRIES)
  console.debug(`[${scope}] ${message}`)
  emit()
  sink?.append([entry])
}

/** Stable between writes, so useSyncExternalStore can compare it. */
export function getLogEntries(): LogEntry[] {
  return entries
}

export function clearLog(): void {
  entries = []
  emit()
  sink?.clear()
}

export function subscribeLog(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The file format: one line per entry, timestamp first, so it can be
 * read with a text editor or tailed after download. */
export function formatLog(list: LogEntry[]): string {
  return list
    .map(
      (entry) =>
        `${new Date(entry.at).toISOString()} [${entry.scope}] ${entry.message}`,
    )
    .join('\n')
}

export function parseLog(text: string): LogEntry[] {
  return text
    .split('\n')
    .map((line) => {
      const match = /^(\S+) \[([^\]]+)\] (.*)$/.exec(line)
      if (!match) return null

      const at = Date.parse(match[1] ?? '')
      if (Number.isNaN(at)) return null
      return { at, scope: match[2] ?? '', message: match[3] ?? '' }
    })
    .filter((entry): entry is LogEntry => entry !== null)
}

function emit(): void {
  for (const listener of listeners) listener()
}
