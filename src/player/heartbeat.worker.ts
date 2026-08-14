/// <reference lib="webworker" />

// Watches the main thread from a separate thread.
//
// A worker runs on its own thread, so a main thread stuck in a long
// task, a synchronous decode or a GC pause stops sending pings while
// this keeps counting. It cannot fix a genuinely dead renderer (a
// crashed process takes its workers with it), which is why the
// extension owns process-level recovery. What it catches is the
// recoverable case: a freeze long enough that the page should restart
// itself once it comes back.
//
// A sleeping device leaves the same trace as a freeze, so each tick is
// judged against this thread's own schedule too; see stallDetector.ts.

import { classifyTick } from './stallDetector.ts'

export type HeartbeatIn =
  | { type: 'configure'; thresholdMs: number }
  | { type: 'ping'; at: number }
  | { type: 'stop' }

export type HeartbeatOut =
  | { type: 'stalled'; gapMs: number }
  | { type: 'resumed'; gapMs: number }

const CHECK_INTERVAL_MS = 1000

let thresholdMs = 30_000
let lastPing = Date.now()
let lastTick = Date.now()
let reported = false
let timer: ReturnType<typeof setInterval> | null = null

function post(message: HeartbeatOut): void {
  ;(self as DedicatedWorkerGlobalScope).postMessage(message)
}

function start(): void {
  if (timer !== null) return
  timer = setInterval(() => {
    const now = Date.now()
    const verdict = classifyTick({ now, lastPing, lastTick, thresholdMs })
    const gap = now - lastPing
    const sinceTick = now - lastTick
    lastTick = now

    if (verdict === 'resumed') {
      // The whole page was suspended, this thread included. The main
      // thread owes nothing for time it was not running, so the clock
      // starts again from here.
      lastPing = now
      reported = false
      post({ type: 'resumed', gapMs: sinceTick })
      return
    }

    if (verdict === 'ok') {
      reported = false
      return
    }

    // One report per stall, not one per tick.
    if (reported) return
    reported = true
    post({ type: 'stalled', gapMs: gap })
  }, CHECK_INTERVAL_MS)
}

self.onmessage = (event: MessageEvent<HeartbeatIn>) => {
  const message = event.data
  switch (message.type) {
    case 'configure':
      thresholdMs = message.thresholdMs
      lastPing = Date.now()
      lastTick = Date.now()
      start()
      break
    case 'ping':
      lastPing = Date.now()
      break
    case 'stop':
      if (timer !== null) clearInterval(timer)
      timer = null
      break
  }
}
