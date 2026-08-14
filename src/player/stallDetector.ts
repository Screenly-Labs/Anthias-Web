// Telling a frozen main thread apart from a sleeping device.
//
// Both look the same from a wall clock: the last ping is minutes old.
// The difference is what the watcher itself did in the meantime. During
// a real stall the watcher runs on its own thread and keeps ticking on
// schedule while the gap grows. When the machine suspends, the display
// sleeps or the tab is frozen, the watcher stops too, so its own ticks
// jump by the length of the outage.
//
// Getting this wrong means a screen that sleeps overnight logs a fault
// and reloads every morning, and those entries bury the real freezes.

/** How far a tick can fall behind its own schedule before the only
 * explanation is that the watcher was frozen as well. Generous next to
 * the one second interval, because a loaded device can be late. */
export const SUSPEND_SLACK_MS = 2500

export type TickVerdict =
  /** The main thread is answering. */
  | 'ok'
  /** Everything was suspended, including this watcher. Not a fault. */
  | 'resumed'
  /** The watcher kept running and the main thread went quiet: a stall. */
  | 'stalled'

export function classifyTick(params: {
  now: number
  /** When the main thread last checked in. */
  lastPing: number
  /** When this watcher last ran, whatever it concluded. */
  lastTick: number
  thresholdMs: number
}): TickVerdict {
  const { now, lastPing, lastTick, thresholdMs } = params

  if (now - lastTick > SUSPEND_SLACK_MS) return 'resumed'
  if (now - lastPing >= thresholdMs) return 'stalled'
  return 'ok'
}
