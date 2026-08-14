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

export type HeartbeatIn =
  | { type: 'configure'; thresholdMs: number }
  | { type: 'ping'; at: number }
  | { type: 'stop' }

export type HeartbeatOut = { type: 'stalled'; gapMs: number }

const CHECK_INTERVAL_MS = 1000

let thresholdMs = 30_000
let lastPing = Date.now()
let reported = false
let timer: ReturnType<typeof setInterval> | null = null

function start(): void {
  if (timer !== null) return
  timer = setInterval(() => {
    const gap = Date.now() - lastPing
    if (gap < thresholdMs) {
      reported = false
      return
    }
    // One report per stall, not one per tick.
    if (reported) return
    reported = true
    ;(self as DedicatedWorkerGlobalScope).postMessage({
      type: 'stalled',
      gapMs: gap,
    } satisfies HeartbeatOut)
  }, CHECK_INTERVAL_MS)
}

self.onmessage = (event: MessageEvent<HeartbeatIn>) => {
  const message = event.data
  switch (message.type) {
    case 'configure':
      thresholdMs = message.thresholdMs
      lastPing = Date.now()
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
