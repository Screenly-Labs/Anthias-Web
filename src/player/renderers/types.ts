import type { Asset, Settings } from '../../data/types.ts'

export type RendererContext = {
  settings: Settings
  /** Non-fatal problems worth recording, e.g. sound being refused.
   * Fatal ones are thrown instead, so the stage can skip the asset. */
  onError: (message: string) => void
}

export interface Renderer {
  /** The element the stage puts into a layer. Created up front so the
   * stage can size it before anything loads. */
  readonly element: HTMLElement

  /** Load far enough to display a first frame. Rejecting here means the
   * asset never becomes visible, so the stage can skip it without the
   * viewer seeing a blank layer. */
  prepare(signal: AbortSignal): Promise<void>

  /** Run the asset's turn. Resolves when it's over: the timer elapsed,
   * the video ended, or the signal aborted. */
  play(signal: AbortSignal): Promise<void>

  destroy(): void
}

/** Duration in milliseconds for the assets that run on a timer.
 * Durations are stored in seconds, and fall back to the
 * default_duration setting when unset. */
export function assetDurationMs(asset: Asset, settings: Settings): number {
  const seconds =
    asset.duration !== null && asset.duration > 0
      ? asset.duration
      : settings.default_duration
  return Math.max(1, seconds) * 1000
}

export function streamingDurationMs(settings: Settings): number {
  return Math.max(1, settings.default_streaming_duration) * 1000
}

/** Resolves after `ms`, or immediately when the signal aborts. Every
 * wait in the player goes through this so a skip is instant. */
export function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const timer = setTimeout(finish, ms)
    signal.addEventListener('abort', finish, { once: true })

    function finish() {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
  })
}

/** Waits for the first of several DOM events, or the abort signal. */
export function firstEvent(
  target: EventTarget,
  events: string[],
  signal: AbortSignal,
): Promise<string | null> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(null)
      return
    }

    const done = (name: string | null) => () => {
      for (const event of events) target.removeEventListener(event, handlers[event]!)
      signal.removeEventListener('abort', onAbort)
      resolve(name)
    }

    const handlers: Record<string, () => void> = {}
    for (const event of events) {
      handlers[event] = done(event)
      target.addEventListener(event, handlers[event]!, { once: true })
    }

    const onAbort = done(null)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}
