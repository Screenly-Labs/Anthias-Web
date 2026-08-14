import type { Asset } from '../../data/types.ts'
import {
  firstEvent,
  streamingDurationMs,
  wait,
  type Renderer,
  type RendererContext,
} from './types.ts'

// requestVideoFrameCallback is Chromium-shipped but absent from the DOM
// lib. It fires once a frame has actually been composited, which is the
// only reliable "safe to reveal this layer" signal for video.
type FrameCallbackVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: () => void) => number
  cancelVideoFrameCallback?: (handle: number) => void
}

/** How often the stall detector samples currentTime, and how long it
 * has to sit still before the asset is called stalled. Ten seconds is
 * long enough to survive a slow seek on a large file. */
const STALL_CHECK_MS = 1000
const STALL_TIMEOUT_MS = 10_000

/** How long to wait for the first composited frame before revealing the
 * layer anyway. requestVideoFrameCallback is tied to compositing and
 * never fires while the document is hidden, so an unbounded wait parks
 * the playback loop on one asset indefinitely, and the heartbeat keeps
 * beating so the watchdog sees nothing wrong. */
const FIRST_FRAME_TIMEOUT_MS = 2000

const STREAM_MIMETYPES = new Set([
  'application/x-mpegurl',
  'application/vnd.apple.mpegurl',
  'application/dash+xml',
  'application/vnd.ms-sstr+xml',
])

const HLS_MIMETYPES = new Set([
  'application/x-mpegurl',
  'application/vnd.apple.mpegurl',
])

export function isHls(asset: Asset): boolean {
  const mimetype = (asset.mimetype ?? '').toLowerCase()
  if (HLS_MIMETYPES.has(mimetype)) return true
  return (asset.uri ?? '').split('?')[0]?.endsWith('.m3u8') ?? false
}

export function isStream(asset: Asset): boolean {
  return STREAM_MIMETYPES.has((asset.mimetype ?? '').toLowerCase())
}

export class VideoRenderer implements Renderer {
  readonly element: FrameCallbackVideo
  #asset: Asset
  #context: RendererContext
  #frameHandle: number | null = null
  #hls: { destroy: () => void } | null = null

  constructor(asset: Asset, context: RendererContext) {
    this.#asset = asset
    this.#context = context

    const video = document.createElement('video') as FrameCallbackVideo
    video.preload = 'auto'
    video.playsInline = true
    video.controls = false
    video.muted = context.settings.audio_muted
    video.style.width = '100%'
    video.style.height = '100%'
    video.style.objectFit = 'contain'
    video.style.display = 'block'
    video.style.backgroundColor = '#000'
    this.element = video
  }

  async prepare(signal: AbortSignal): Promise<void> {
    const uri = this.#asset.uri
    if (!uri) throw new Error('Video asset has no uri')

    if (isHls(this.#asset)) await this.#attachHls(uri)
    else this.element.src = uri

    this.element.load()

    const event = await firstEvent(
      this.element,
      ['loadeddata', 'error'],
      signal,
    )
    if (event === 'error') {
      throw new Error(this.element.error?.message ?? 'Video failed to load')
    }
    if (signal.aborted) throw new Error('aborted')

    // Decode one frame before the stage reveals the layer. Without this
    // the crossfade can land on black even though the metadata is in.
    await this.#firstFrame(signal)
  }

  async play(signal: AbortSignal): Promise<void> {
    try {
      await this.element.play()
    } catch (err) {
      // Autoplay refused. A muted retry is the only thing that works
      // without a user gesture; see docs/autoplay.md for the real fix.
      if (!this.element.muted) {
        this.element.muted = true
        try {
          await this.element.play()
          this.#context.onError('Autoplay blocked with sound, playing muted')
        } catch (retryErr) {
          this.#context.onError(`Video refused to play: ${String(retryErr)}`)
          return
        }
      } else {
        this.#context.onError(`Video refused to play: ${String(err)}`)
        return
      }
    }

    if (isStream(this.#asset)) {
      // A live stream has no end, so it runs for the configured
      // streaming duration. The stall
      // detector still applies: a stream that dies mid-play would
      // otherwise hold a frozen frame for the whole duration, which is
      // five minutes by default.
      const streamStall = this.#watchForStall(signal)
      try {
        await Promise.race([
          wait(streamingDurationMs(this.#context.settings), signal),
          streamStall.promise,
        ])
      } finally {
        streamStall.cancel()
      }
      return
    }

    const stall = this.#watchForStall(signal)
    try {
      const event = await Promise.race([
        firstEvent(this.element, ['ended', 'error'], signal),
        stall.promise,
      ])

      if (event === 'error') {
        throw new Error(
          this.element.error?.message ?? 'Video failed during playback',
        )
      }
    } finally {
      stall.cancel()
    }
  }

  /** A video whose currentTime stops advancing is stalled: the network
   * died mid-buffer, or the decoder gave up. Without this the playlist
   * parks on a frozen frame until someone notices, which on signage can
   * be days. Throwing hands it to the player's watchdog. */
  #watchForStall(signal: AbortSignal): {
    promise: Promise<never>
    cancel: () => void
  } {
    let timer: ReturnType<typeof setInterval> | null = null
    let lastTime = -1
    let stalledFor = 0

    const promise = new Promise<never>((_resolve, reject) => {
      const stop = () => {
        if (timer !== null) clearInterval(timer)
        timer = null
      }

      timer = setInterval(() => {
        if (signal.aborted || this.element.ended) {
          stop()
          return
        }

        // Nothing is on screen while the document is hidden, and
        // browsers suspend media there, so a frozen currentTime means
        // nothing. Counting it would disable perfectly good assets on a
        // device that was merely backgrounded for a while.
        if (document.hidden) {
          stalledFor = 0
          return
        }

        // The renderer never pauses itself, so a paused element while
        // visible is the browser or the decoder giving up. Ask once for
        // it to resume, and keep counting: if it stays paused it is a
        // stall like any other, rather than a frozen frame that holds
        // the screen for the whole duration.
        if (this.element.paused) {
          void this.element.play().catch(() => {})
        }

        if (this.element.currentTime === lastTime) {
          stalledFor += STALL_CHECK_MS
          if (stalledFor >= STALL_TIMEOUT_MS) {
            stop()
            reject(
              new Error(
                `Playback stalled at ${this.element.currentTime.toFixed(1)}s`,
              ),
            )
          }
          return
        }

        lastTime = this.element.currentTime
        stalledFor = 0
      }, STALL_CHECK_MS)
    })

    return {
      promise,
      cancel: () => {
        if (timer !== null) clearInterval(timer)
        timer = null
      },
    }
  }

  /** MSE playback for HLS. Loaded on demand so a library of plain MP4s
   * never pays for the parser, and skipped entirely on a browser with
   * native HLS (Safari, and Chrome on some Android builds). */
  async #attachHls(uri: string): Promise<void> {
    // MSE first, native second. Chrome answers 'maybe' to
    // canPlayType('application/vnd.apple.mpegurl') and then cannot play
    // the stream, so that answer can't be trusted. Only Safari plays
    // HLS natively, and Hls.isSupported() is false there.
    const { default: Hls } = await import('hls.js')

    if (!Hls.isSupported()) {
      if (this.element.canPlayType('application/vnd.apple.mpegurl')) {
        this.element.src = uri
        return
      }
      throw new Error('This browser cannot play HLS streams')
    }

    const hls = new Hls({ enableWorker: true })
    this.#hls = hls
    hls.on(Hls.Events.ERROR, (_event, data) => {
      // Only fatal errors matter: hls.js recovers from the rest by
      // itself, and reporting them would fill the error log with noise
      // from a stream that is playing fine.
      if (data.fatal) this.#context.onError(`HLS: ${data.details}`)
    })
    hls.loadSource(uri)
    hls.attachMedia(this.element)
  }

  destroy(): void {
    this.#hls?.destroy()
    this.#hls = null

    if (this.#frameHandle !== null) {
      this.element.cancelVideoFrameCallback?.(this.#frameHandle)
      this.#frameHandle = null
    }
    this.element.pause()
    this.element.removeAttribute('src')
    this.element.load()
    this.element.remove()
  }

  async #firstFrame(signal: AbortSignal): Promise<void> {
    if (!this.element.requestVideoFrameCallback) return

    await new Promise<void>((resolve) => {
      const timer = setTimeout(done, FIRST_FRAME_TIMEOUT_MS)

      function done(this: void) {
        clearTimeout(timer)
        signal.removeEventListener('abort', done)
        resolve()
      }

      this.#frameHandle = this.element.requestVideoFrameCallback!(done)
      signal.addEventListener('abort', done, { once: true })

      // Painting the first frame needs the pipeline moving. Seeking to
      // the start is enough on Chromium and avoids autoplay policy.
      if (this.element.currentTime === 0) this.element.currentTime = 0.001
    })
  }
}
