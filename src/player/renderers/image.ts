import type { Asset } from '../../data/types.ts'
import {
  assetDurationMs,
  wait,
  type Renderer,
  type RendererContext,
} from './types.ts'

/** Images decode before the stage swaps layers, so the crossfade never
 * lands on a half-painted frame. */
export class ImageRenderer implements Renderer {
  readonly element: HTMLImageElement
  #asset: Asset
  #context: RendererContext

  constructor(asset: Asset, context: RendererContext) {
    this.#asset = asset
    this.#context = context

    const img = document.createElement('img')
    img.decoding = 'async'
    img.style.width = '100%'
    img.style.height = '100%'
    img.style.objectFit = 'contain'
    img.style.display = 'block'
    this.element = img
  }

  async prepare(signal: AbortSignal): Promise<void> {
    const uri = this.#asset.uri
    if (!uri) throw new Error('Image asset has no uri')

    this.element.src = uri
    // decode() resolves once the bitmap is ready to paint, which is a
    // stronger guarantee than the load event.
    await this.element.decode()
    if (signal.aborted) throw new Error('aborted')
  }

  async play(signal: AbortSignal): Promise<void> {
    await wait(assetDurationMs(this.#asset, this.#context.settings), signal)
  }

  destroy(): void {
    this.element.removeAttribute('src')
    this.element.remove()
  }
}
