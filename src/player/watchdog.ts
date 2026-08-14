// Asset-level recovery.
//
// This is the half of the watchdog a page can do for itself: notice
// that an asset keeps failing and take it out of the rotation, so one
// broken file can't turn the playlist into a slideshow of error
// screens. Recovery from a wedged or crashed page needs a process
// outside the page, which is the extension's job.
//
// The trigger is playback failing rather than a reachability probe:
// CORS makes a HEAD request useless from a browser, so the only honest
// signal is the asset refusing to play.

export type FailureKind = 'decode' | 'network' | 'stall' | 'load' | 'unknown'

/** Consecutive failures before an asset is disabled. Three is enough to
 * rule out a transient network blip on a URL asset without leaving a
 * broken file in rotation for long. */
export const FAILURES_BEFORE_DISABLE = 3

export type WatchdogEvents = {
  /** Called once, when an asset crosses the failure threshold. */
  onDisable: (assetId: string, reason: string) => void
  onFailure: (assetId: string, kind: FailureKind, message: string) => void
  /** Injectable for tests. Defaults to the browser's own answer. */
  isOnline?: () => boolean
}

export class Watchdog {
  #failures = new Map<string, number>()
  #events: WatchdogEvents
  #isOnline: () => boolean

  constructor(events: WatchdogEvents) {
    this.#events = events
    this.#isOnline =
      events.isOnline ??
      (() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  }

  /** A successful turn clears the asset's history: an asset that plays
   * once is not on its way out, however badly it behaved yesterday. */
  succeeded(assetId: string): void {
    this.#failures.delete(assetId)
  }

  failed(assetId: string, kind: FailureKind, message: string): void {
    // A device with no network fails every remote asset in turn. Left
    // counting, a few minutes offline would disable the whole playlist
    // permanently, and nothing would play when the network came back
    // until someone re-enabled each asset by hand. The failure is still
    // recorded; it just doesn't count towards giving up on the asset.
    if (!this.#isOnline()) {
      this.#events.onFailure(assetId, kind, message)
      return
    }

    const count = (this.#failures.get(assetId) ?? 0) + 1
    this.#failures.set(assetId, count)
    this.#events.onFailure(assetId, kind, message)

    if (count >= FAILURES_BEFORE_DISABLE) {
      this.#failures.delete(assetId)
      this.#events.onDisable(
        assetId,
        `Disabled after ${count} consecutive failures: ${message}`,
      )
    }
  }

  failureCount(assetId: string): number {
    return this.#failures.get(assetId) ?? 0
  }

  reset(): void {
    this.#failures.clear()
  }
}

/** Classifies a thrown error into the kinds the error log records.
 * Nothing here is load-bearing; it exists so System info can say
 * "network" rather than showing the operator a stack trace. */
export function classifyFailure(error: unknown): FailureKind {
  const message = (
    error instanceof Error ? error.message : String(error)
  ).toLowerCase()

  if (message.includes('stall')) return 'stall'
  if (message.includes('decode') || message.includes('format')) return 'decode'
  if (
    message.includes('network') ||
    message.includes('fetch') ||
    message.includes('404')
  ) {
    return 'network'
  }
  if (message.includes('load') || message.includes('timed out')) return 'load'
  return 'unknown'
}
