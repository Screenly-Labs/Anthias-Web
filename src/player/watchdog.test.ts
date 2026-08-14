import { describe, expect, test } from 'bun:test'

import {
  FAILURES_BEFORE_DISABLE,
  Watchdog,
  classifyFailure,
} from './watchdog.ts'

function harness({ online = true }: { online?: boolean } = {}) {
  const disabled: string[] = []
  const failures: string[] = []
  const watchdog = new Watchdog({
    onDisable: (assetId) => disabled.push(assetId),
    onFailure: (assetId) => failures.push(assetId),
    isOnline: () => online,
  })
  return { watchdog, disabled, failures }
}

describe('Watchdog', () => {
  test('disables an asset after consecutive failures', () => {
    const { watchdog, disabled, failures } = harness()

    for (let index = 0; index < FAILURES_BEFORE_DISABLE; index += 1) {
      expect(disabled).toHaveLength(0)
      watchdog.failed('broken', 'decode', 'nope')
    }

    expect(disabled).toEqual(['broken'])
    expect(failures).toHaveLength(FAILURES_BEFORE_DISABLE)
  })

  test('a success clears the history', () => {
    const { watchdog, disabled } = harness()

    watchdog.failed('flaky', 'network', 'timeout')
    watchdog.failed('flaky', 'network', 'timeout')
    watchdog.succeeded('flaky')
    watchdog.failed('flaky', 'network', 'timeout')

    expect(watchdog.failureCount('flaky')).toBe(1)
    expect(disabled).toHaveLength(0)
  })

  test('counts each asset separately', () => {
    const { watchdog, disabled } = harness()

    watchdog.failed('a', 'decode', 'x')
    watchdog.failed('b', 'decode', 'x')
    watchdog.failed('a', 'decode', 'x')

    expect(watchdog.failureCount('a')).toBe(2)
    expect(watchdog.failureCount('b')).toBe(1)
    expect(disabled).toHaveLength(0)
  })

  test('does not disable again on every failure past the threshold', () => {
    const { watchdog, disabled } = harness()

    for (let index = 0; index < FAILURES_BEFORE_DISABLE + 2; index += 1) {
      watchdog.failed('broken', 'decode', 'nope')
    }

    // Crossing the threshold clears the count, so the two failures
    // after it start a fresh run rather than firing again. By then the
    // asset is disabled in the document and out of rotation anyway.
    expect(disabled).toEqual(['broken'])
    expect(watchdog.failureCount('broken')).toBe(2)
  })
})

describe('classifyFailure', () => {
  test('maps messages to the kinds the error log records', () => {
    expect(classifyFailure(new Error('Playback stalled'))).toBe('stall')
    expect(classifyFailure(new Error('The image could not be decoded'))).toBe(
      'decode',
    )
    expect(classifyFailure(new Error('Failed to fetch'))).toBe('network')
    expect(classifyFailure(new Error('timed out reading metadata'))).toBe(
      'load',
    )
    expect(classifyFailure('something else entirely')).toBe('unknown')
  })
})

describe('offline', () => {
  test('records failures but never disables while offline', () => {
    // A few minutes without network would otherwise strike out every
    // remote asset and leave the device with an empty playlist.
    const { watchdog, disabled, failures } = harness({ online: false })

    for (let index = 0; index < FAILURES_BEFORE_DISABLE * 3; index += 1) {
      watchdog.failed('remote', 'network', 'Failed to fetch')
    }

    expect(failures).toHaveLength(FAILURES_BEFORE_DISABLE * 3)
    expect(disabled).toEqual([])
    expect(watchdog.failureCount('remote')).toBe(0)
  })

  test('still disables a broken asset when the network is up', () => {
    const { watchdog, disabled } = harness({ online: true })

    for (let index = 0; index < FAILURES_BEFORE_DISABLE; index += 1) {
      watchdog.failed('broken', 'decode', 'nope')
    }

    expect(disabled).toEqual(['broken'])
  })
})
