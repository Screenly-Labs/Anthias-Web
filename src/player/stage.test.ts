import { describe, expect, test } from 'bun:test'

import { DEFAULT_SETTINGS, createAsset, type Asset } from '../data/types.ts'
import type { Renderer } from './renderers/index.ts'
import { Stage } from './stage.ts'

const FADE_MS = 10

/** Long enough for a scheduled teardown to have fired. */
function afterFade(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, FADE_MS * 3))
}

/** A renderer whose lifecycle the test drives: prepare and play resolve
 * only when told to, so the interleavings the real player produces
 * (present N+1 starting while N's teardown is pending) can be staged
 * deliberately. */
class FakeRenderer implements Renderer {
  readonly element: HTMLElement
  readonly label: string

  prepared = false
  playing = false
  destroyed = false
  prepareError: Error | null = null

  #releasePlay: (() => void) | null = null
  #releasePrepare: (() => void) | null = null
  #gatePrepare: boolean

  constructor(label: string, { gatePrepare = false } = {}) {
    this.label = label
    this.#gatePrepare = gatePrepare
    this.element = document.createElement('div')
    this.element.dataset.label = label
  }

  async prepare(signal: AbortSignal): Promise<void> {
    if (this.#gatePrepare) {
      await new Promise<void>((resolve) => {
        this.#releasePrepare = resolve
      })
    }
    if (this.prepareError) throw this.prepareError
    if (signal.aborted) throw new Error('aborted')
    this.prepared = true
  }

  play(signal: AbortSignal): Promise<void> {
    this.playing = true
    return new Promise<void>((resolve) => {
      const finish = () => {
        this.playing = false
        resolve()
      }
      this.#releasePlay = finish
      signal.addEventListener('abort', finish, { once: true })
    })
  }

  destroy(): void {
    this.destroyed = true
    this.element.remove()
  }

  /** Ends this asset's turn, as an image timer or a video 'ended' would. */
  finishPlaying(): void {
    this.#releasePlay?.()
  }

  releasePrepare(): void {
    this.#releasePrepare?.()
  }
}

function harness(
  options: { gatePrepareAt?: number; prepareErrorAt?: number } = {},
) {
  const root = document.createElement('div')
  document.body.append(root)

  const renderers: FakeRenderer[] = []
  const errors: string[] = []

  const stage = new Stage(root, {
    fadeMs: FADE_MS,
    onError: (message) => errors.push(message),
    createRenderer: () => {
      const index = renderers.length
      const renderer = new FakeRenderer(`asset-${index + 1}`, {
        gatePrepare: index === options.gatePrepareAt,
      })
      if (index === options.prepareErrorAt) {
        renderer.prepareError = new Error('decode failed')
      }
      renderers.push(renderer)
      return renderer
    },
  })

  const present = (asset: Asset, signal: AbortSignal) =>
    stage.present(asset, DEFAULT_SETTINGS, signal)

  return { root, stage, renderers, errors, present }
}

const asset = (name: string) => createAsset({ name, mimetype: 'image/png' })

describe('Stage layer swapping', () => {
  test('the revealed asset survives the previous asset teardown', async () => {
    // The teardown scheduled when asset 1 is replaced must not fire
    // during asset 2's turn: this layer object is recycled, so it would
    // destroy whatever is on screen.
    const { renderers, present, root } = harness()
    const controller = new AbortController()

    const first = present(asset('one'), controller.signal)
    await Promise.resolve()
    renderers[0]!.finishPlaying()
    await first

    const second = present(asset('two'), controller.signal)
    await Promise.resolve()
    await afterFade()

    expect(renderers[1]!.destroyed).toBe(false)
    expect(root.contains(renderers[1]!.element)).toBe(true)

    renderers[1]!.finishPlaying()
    await second
  })

  test('the outgoing renderer is destroyed once the fade ends, not after the next turn', async () => {
    const { renderers, present } = harness()
    const controller = new AbortController()

    const first = present(asset('one'), controller.signal)
    await Promise.resolve()
    renderers[0]!.finishPlaying()
    await first

    expect(renderers[0]!.destroyed).toBe(false)

    const second = present(asset('two'), controller.signal)
    await Promise.resolve()
    await afterFade()

    // Asset 2 is still playing, and asset 1 is already gone: a hidden
    // video must not keep running through the next asset's turn.
    expect(renderers[1]!.playing).toBe(true)
    expect(renderers[0]!.destroyed).toBe(true)

    renderers[1]!.finishPlaying()
    await second
  })

  test('alternates layers so the incoming asset is prepared off screen', async () => {
    const { renderers, present, root } = harness()
    const controller = new AbortController()

    const first = present(asset('one'), controller.signal)
    await Promise.resolve()

    const layers = [...root.children] as HTMLElement[]
    expect(layers).toHaveLength(2)
    expect(layers[1]?.contains(renderers[0]!.element)).toBe(true)
    expect(layers[1]?.style.opacity).toBe('1')
    expect(layers[0]?.style.opacity).toBe('0')

    renderers[0]!.finishPlaying()
    await first

    const second = present(asset('two'), controller.signal)
    await Promise.resolve()

    expect(layers[0]?.contains(renderers[1]!.element)).toBe(true)
    expect(layers[0]?.style.opacity).toBe('1')
    expect(layers[1]?.style.opacity).toBe('0')

    renderers[1]!.finishPlaying()
    await second
  })

  test('a slow prepare does not clear the layer showing the current asset', async () => {
    // Asset 2 sits in prepare (a video buffering, an iframe loading)
    // while asset 1's teardown timer fires. Asset 1 is on screen and
    // must stay there until asset 2 is actually ready.
    const { renderers, present, root } = harness({ gatePrepareAt: 1 })
    const controller = new AbortController()

    const first = present(asset('one'), controller.signal)
    await Promise.resolve()
    renderers[0]!.finishPlaying()
    await first

    const second = present(asset('two'), controller.signal)
    await Promise.resolve()
    await afterFade()

    expect(renderers[0]!.destroyed).toBe(false)
    expect(root.contains(renderers[0]!.element)).toBe(true)

    renderers[1]!.releasePrepare()
    await Promise.resolve()
    await Promise.resolve()
    renderers[1]!.finishPlaying()
    await second
  })
})

describe('Stage failure paths', () => {
  test('a prepare failure destroys the renderer and propagates', async () => {
    const { renderers, present } = harness({ prepareErrorAt: 0 })
    const controller = new AbortController()

    await expect(present(asset('bad'), controller.signal)).rejects.toThrow(
      /decode failed/,
    )
    expect(renderers[0]!.destroyed).toBe(true)
  })

  test('an abort during prepare never reveals the asset', async () => {
    const { renderers, present, root } = harness({ gatePrepareAt: 0 })
    const controller = new AbortController()

    const promise = present(asset('one'), controller.signal)
    await Promise.resolve()
    controller.abort()
    renderers[0]!.releasePrepare()

    await expect(promise).rejects.toThrow(/aborted/)
    expect(renderers[0]!.destroyed).toBe(true)
    expect(root.contains(renderers[0]!.element)).toBe(false)
  })

  test('a skip mid-play ends the turn without destroying too early', async () => {
    const { renderers, present } = harness()
    const controller = new AbortController()

    const promise = present(asset('one'), controller.signal)
    await Promise.resolve()

    controller.abort()
    await promise

    // The player loop, not the stage, decides what happens next: the
    // asset stays on screen until its replacement is ready.
    expect(renderers[0]!.destroyed).toBe(false)
  })
})

describe('Stage teardown', () => {
  test('clear cancels pending teardowns and empties both layers', async () => {
    const { stage, renderers, present, root } = harness()
    const controller = new AbortController()

    const first = present(asset('one'), controller.signal)
    await Promise.resolve()
    renderers[0]!.finishPlaying()
    await first

    const second = present(asset('two'), controller.signal)
    await Promise.resolve()

    stage.clear()

    expect(renderers[1]!.destroyed).toBe(true)
    expect(root.querySelector('[data-label]')).toBeNull()

    await afterFade()
    // The cancelled timer must not fire a second destroy after clear.
    expect(renderers.filter((item) => !item.destroyed)).toHaveLength(0)

    renderers[1]!.finishPlaying()
    await second
  })

  test('showElement replaces the front layer content', async () => {
    const { stage, renderers, present, root } = harness()
    const controller = new AbortController()

    const first = present(asset('one'), controller.signal)
    await Promise.resolve()

    const splash = document.createElement('p')
    splash.dataset.splash = 'true'
    stage.showElement(splash)

    expect(renderers[0]!.destroyed).toBe(true)
    expect(root.querySelector('[data-splash]')).not.toBeNull()

    renderers[0]!.finishPlaying()
    await first
  })
})
