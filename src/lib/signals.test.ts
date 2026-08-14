import { describe, expect, test } from 'bun:test'

import { anySignal } from './signals.ts'

describe('anySignal', () => {
  test('aborts when any input aborts', () => {
    const a = new AbortController()
    const b = new AbortController()
    const combined = anySignal([a.signal, b.signal])

    expect(combined.aborted).toBe(false)
    b.abort()
    expect(combined.aborted).toBe(true)
  })

  test('is already aborted when an input was', () => {
    const a = new AbortController()
    a.abort()

    expect(anySignal([a.signal, new AbortController().signal]).aborted).toBe(
      true,
    )
  })

  test('a per-asset abort leaves the loop signal usable', () => {
    // The shape the player relies on: one long-lived loop signal
    // combined with a throwaway signal per asset, thousands of times.
    const loop = new AbortController()

    for (let index = 0; index < 100; index += 1) {
      const perAsset = new AbortController()
      const combined = anySignal([loop.signal, perAsset.signal])
      perAsset.abort()
      expect(combined.aborted).toBe(true)
    }

    expect(loop.signal.aborted).toBe(false)
    const fresh = anySignal([loop.signal, new AbortController().signal])
    loop.abort()
    expect(fresh.aborted).toBe(true)
  })
})
