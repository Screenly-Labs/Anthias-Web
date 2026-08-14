// Liveness signal from the player.
//
// It goes two places. A worker watches for the main thread going quiet
// (see heartbeat.worker.ts), and, once the extension exists, the same
// signal goes out over a long-lived port so something outside the page
// can reload or restart it. The page half is the weaker of the two by
// definition: a process that has crashed cannot report that it crashed.

import { debugLog } from '../lib/log.ts'
import { sendHeartbeat } from '../platform/extension.ts'
import type { HeartbeatIn, HeartbeatOut } from './heartbeat.worker.ts'

export type HeartbeatState = {
  /** Asset the player believes is on screen. */
  assetId: string | null
  /** Monotonic count of scheduler turns, so a consumer can tell a
   * playing device from a stuck-but-responsive one. */
  ticks: number
}

export type HeartbeatOptions = {
  intervalMs?: number
  /** Silence longer than this is reported as a stall. */
  thresholdMs?: number
  onStall: (gapMs: number) => void
}

const DEFAULT_INTERVAL_MS = 5000
const DEFAULT_THRESHOLD_MS = 30_000

export class Heartbeat {
  #worker: Worker | null = null
  #timer: ReturnType<typeof setInterval> | null = null
  #state: HeartbeatState = { assetId: null, ticks: 0 }

  start(options: HeartbeatOptions): void {
    if (this.#timer !== null) return

    const interval = options.intervalMs ?? DEFAULT_INTERVAL_MS
    const threshold = options.thresholdMs ?? DEFAULT_THRESHOLD_MS

    try {
      this.#worker = new Worker(
        new URL('./heartbeat.worker.ts', import.meta.url),
        { type: 'module' },
      )
      this.#worker.onmessage = (event: MessageEvent<HeartbeatOut>) => {
        const message = event.data
        if (message.type === 'stalled') {
          options.onStall(message.gapMs)
          return
        }
        // Worth a line in the log but not in the error list: a screen
        // that slept overnight is not a fault, and burying real stalls
        // under one entry per morning would waste the log.
        debugLog(
          'player',
          `Resumed after ${Math.round(message.gapMs / 1000)}s suspended`,
        )
      }
      this.#post({ type: 'configure', thresholdMs: threshold })
    } catch {
      // No worker (blocked, or an environment without them). The player
      // runs; it just loses this detector.
      this.#worker = null
    }

    this.#timer = setInterval(() => {
      this.#post({ type: 'ping', at: Date.now() })
      // The same signal goes to the extension, which is the only thing
      // that can recover a page that has stopped running entirely.
      sendHeartbeat(this.#state.assetId, this.#state.ticks)
    }, interval)
  }

  /** Called by the player on every asset change. */
  update(state: Partial<HeartbeatState>): void {
    this.#state = {
      ...this.#state,
      ...state,
      ticks: this.#state.ticks + 1,
    }
  }

  get state(): HeartbeatState {
    return this.#state
  }

  stop(): void {
    if (this.#timer !== null) clearInterval(this.#timer)
    this.#timer = null

    this.#post({ type: 'stop' })
    this.#worker?.terminate()
    this.#worker = null
  }

  #post(message: HeartbeatIn): void {
    this.#worker?.postMessage(message)
  }
}
