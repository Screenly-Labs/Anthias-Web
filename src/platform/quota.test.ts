import { describe, expect, test } from 'bun:test'

import { HEADROOM_BYTES, availableBytes, hasRoomFor } from './quota.ts'

const GB = 1024 ** 3

describe('availableBytes', () => {
  test('subtracts usage and the headroom', () => {
    expect(availableBytes({ usage: 1 * GB, quota: 10 * GB })).toBe(
      9 * GB - HEADROOM_BYTES,
    )
  })

  test('never goes negative', () => {
    expect(availableBytes({ usage: 10 * GB, quota: 10 * GB })).toBe(0)
  })

  test('is null when the browser will not say', () => {
    expect(availableBytes({ usage: null, quota: null })).toBeNull()
    expect(availableBytes({ usage: 5, quota: null })).toBeNull()
  })
})

describe('hasRoomFor', () => {
  test('allows a file that fits', () => {
    expect(hasRoomFor(100 * 1024 * 1024, { usage: 0, quota: 10 * GB })).toBe(
      true,
    )
  })

  test('refuses a file that would eat the headroom', () => {
    expect(hasRoomFor(2 * GB, { usage: 9 * GB, quota: 10 * GB })).toBe(false)
  })

  test('allows anything when the estimate is unknown', () => {
    // Refusing on a guess is worse than letting the write fail.
    expect(hasRoomFor(50 * GB, { usage: null, quota: null })).toBe(true)
  })
})
