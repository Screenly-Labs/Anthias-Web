// Two stacked layers, one visible and one being prepared.
//
// The rule that keeps black frames out: nothing is revealed until its
// renderer says it has a first frame, and the outgoing renderer is only
// destroyed after the fade has finished.

import type { Asset, Settings } from '../data/types.ts'
import {
  createRenderer,
  type Renderer,
  type RendererContext,
} from './renderers/index.ts'

const FADE_MS = 300

type Layer = {
  element: HTMLDivElement
  renderer: Renderer | null
}

export type StageOptions = {
  onError?: (message: string, asset: Asset | null) => void
  /** Set to 0 to cut instead of fade. */
  fadeMs?: number
  /** Injectable so the layer-swap and teardown sequencing can be tested
   * without loading real media. Defaults to the mimetype dispatch. */
  createRenderer?: (asset: Asset, context: RendererContext) => Renderer
}

export class Stage {
  #root: HTMLElement
  #layers: [Layer, Layer]
  #front = 0
  #options: StageOptions
  #pending = new Map<number, () => void>()

  constructor(root: HTMLElement, options: StageOptions = {}) {
    this.#root = root
    this.#options = options
    this.#root.style.position = 'relative'
    this.#root.style.overflow = 'hidden'
    this.#root.style.backgroundColor = '#000'

    this.#layers = [this.#createLayer(1), this.#createLayer(0)]
    for (const layer of this.#layers) this.#root.append(layer.element)
  }

  /** Prepare the asset off-screen, reveal it, then run its turn.
   * Resolves when the asset is done or the signal aborts. Rejects only
   * if the asset could not be shown at all, which the caller treats as
   * "skip to the next one". */
  async present(
    asset: Asset,
    settings: Settings,
    signal: AbortSignal,
  ): Promise<void> {
    const back = this.#layers[this.#front === 0 ? 1 : 0]!
    const front = this.#layers[this.#front]!

    const factory = this.#options.createRenderer ?? createRenderer
    const renderer = factory(asset, {
      settings,
      onError: (message) => this.#options.onError?.(message, asset),
    })
    back.element.replaceChildren(renderer.element)

    // destroy() removes the renderer's own element, so these paths must
    // not clear the whole layer: it may be holding an element that a
    // pending teardown is still responsible for.
    try {
      await renderer.prepare(signal)
    } catch (err) {
      renderer.destroy()
      throw err
    }

    if (signal.aborted) {
      renderer.destroy()
      return
    }

    // Capture the outgoing renderer now, at the swap. Scheduling this
    // teardown after play() instead would let the timer fire during the
    // *next* asset's turn, by which point this layer object has been
    // recycled as the incoming layer, and the timer would destroy the
    // asset that is currently on screen.
    const outgoing = front.renderer
    front.renderer = null
    back.renderer = renderer
    this.#reveal(back, front)
    this.#scheduleTeardown(front, outgoing)

    await renderer.play(signal)
  }

  /** Destroys the outgoing renderer once the fade that hid it has
   * finished. The element check matters: by the time this fires the
   * layer may already hold the next asset, and clearing it then would
   * blank the screen. */
  #scheduleTeardown(layer: Layer, outgoing: Renderer | null): void {
    if (!outgoing) return

    const element = outgoing.element
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      outgoing.destroy()
      if (layer.element.firstChild === element) layer.element.replaceChildren()
    }

    const timer = window.setTimeout(() => {
      this.#pending.delete(timer)
      finish()
    }, this.#fadeMs())

    this.#pending.set(timer, finish)
  }

  clear(): void {
    // Run the pending teardowns rather than dropping them. Once a
    // renderer has been swapped out its layer no longer references it,
    // so the timer is its only owner: cancelling alone would leave a
    // hidden video playing for the life of the page.
    for (const [timer, finish] of this.#pending) {
      window.clearTimeout(timer)
      finish()
    }
    this.#pending.clear()

    for (const layer of this.#layers) {
      layer.renderer?.destroy()
      layer.renderer = null
      layer.element.replaceChildren()
      layer.element.style.opacity = '0'
    }
    this.#layers[0]!.element.style.opacity = '1'
    this.#front = 0
  }

  /** Puts arbitrary content (the splash screen) on the front layer. */
  showElement(element: HTMLElement): void {
    const front = this.#layers[this.#front]!
    front.renderer?.destroy()
    front.renderer = null
    front.element.replaceChildren(element)
    front.element.style.opacity = '1'
  }

  destroy(): void {
    this.clear()
    for (const layer of this.#layers) layer.element.remove()
  }

  #reveal(next: Layer, previous: Layer): void {
    next.element.style.opacity = '1'
    previous.element.style.opacity = '0'
    this.#front = this.#front === 0 ? 1 : 0
  }

  #fadeMs(): number {
    return this.#options.fadeMs ?? FADE_MS
  }

  #createLayer(opacity: number): Layer {
    const element = document.createElement('div')
    element.style.position = 'absolute'
    element.style.inset = '0'
    element.style.opacity = String(opacity)
    element.style.transition = `opacity ${this.#options.fadeMs ?? FADE_MS}ms linear`
    return { element, renderer: null }
  }
}
