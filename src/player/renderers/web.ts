import { REFRESH_INTERVAL_S_MAX, type Asset } from '../../data/types.ts'
import { anySignal } from '../../lib/signals.ts'
import { isSelfReference } from '../../data/uri.ts'
import {
  assetDurationMs,
  firstEvent,
  wait,
  type Renderer,
  type RendererContext,
} from './types.ts'

/** How long to wait for a page before giving up and showing it anyway.
 * A site that never fires load (a hanging tracker, a slow font) should
 * not stall the whole playlist. */
const LOAD_TIMEOUT_MS = 20000

/** Clamp for metadata.refresh_interval_s, matching the
 * clamp_refresh_interval(). */
export function clampRefreshInterval(value: unknown): number {
  const interval = Number(value)
  if (!Number.isFinite(interval)) return 0
  return Math.max(0, Math.min(Math.trunc(interval), REFRESH_INTERVAL_S_MAX))
}

export class WebRenderer implements Renderer {
  readonly element: HTMLIFrameElement
  #asset: Asset
  #context: RendererContext
  #refreshTimer: ReturnType<typeof setInterval> | null = null

  constructor(asset: Asset, context: RendererContext) {
    this.#asset = asset
    this.#context = context

    const frame = document.createElement('iframe')
    frame.style.width = '100%'
    frame.style.height = '100%'
    frame.style.border = '0'
    frame.style.display = 'block'
    frame.style.backgroundColor = '#fff'
    frame.setAttribute('allow', 'autoplay; fullscreen; encrypted-media')
    frame.setAttribute('referrerpolicy', 'no-referrer-when-downgrade')
    // Deliberately not sandboxed: signage pages routinely need scripts,
    // storage and same-origin XHR, and the frame already runs on a
    // dedicated device.
    this.element = frame
  }

  async prepare(signal: AbortSignal): Promise<void> {
    const uri = this.#asset.uri
    if (!uri) throw new Error('Web asset has no uri')
    // A schemeless or same-origin address would load the player inside
    // its own iframe, which reads as "the preview is showing the wrong
    // thing" rather than as a bad address.
    if (isSelfReference(uri)) {
      throw new Error(`Refusing to embed the player in itself: ${uri}`)
    }

    this.element.src = uri

    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(), LOAD_TIMEOUT_MS)
    const combined = anySignal([signal, timeout.signal])
    try {
      await firstEvent(this.element, ['load'], combined)
    } finally {
      clearTimeout(timer)
    }

    if (signal.aborted) throw new Error('aborted')

    // A frame refused by X-Frame-Options or CSP frame-ancestors is
    // indistinguishable from one that loaded: both fire load, both
    // throw SecurityError on contentWindow, both report a null
    // contentDocument, because the refusal commits an opaque-origin
    // error page. So a blocked site holds the screen blank for its
    // duration and the watchdog never sees a failure to act on. The
    // extension is the fix; the add dialog says so up front.
  }

  async play(signal: AbortSignal): Promise<void> {
    const refresh = clampRefreshInterval(
      this.#asset.metadata.refresh_interval_s,
    )
    if (refresh > 0) {
      this.#refreshTimer = setInterval(() => {
        // Re-assigning src survives pages that block location.reload().
        this.element.src = this.#asset.uri ?? ''
      }, refresh * 1000)
    }

    try {
      await wait(assetDurationMs(this.#asset, this.#context.settings), signal)
    } finally {
      this.#clearRefresh()
    }
  }

  destroy(): void {
    this.#clearRefresh()
    this.element.removeAttribute('src')
    this.element.remove()
  }

  #clearRefresh(): void {
    if (this.#refreshTimer !== null) {
      clearInterval(this.#refreshTimer)
      this.#refreshTimer = null
    }
  }
}
