import { describe, expect, test } from 'bun:test'

import { classifyTick } from './stallDetector.ts'

const THRESHOLD = 30_000
const SECOND = 1000

describe('classifyTick', () => {
  test('a recent ping is fine', () => {
    const now = 100_000
    expect(
      classifyTick({
        now,
        lastPing: now - 4 * SECOND,
        lastTick: now - SECOND,
        thresholdMs: THRESHOLD,
      }),
    ).toBe('ok')
  })

  test('reports a stall when the watcher kept running and the pings stopped', () => {
    const now = 100_000
    expect(
      classifyTick({
        now,
        lastPing: now - 31 * SECOND,
        // On schedule: this thread was never frozen.
        lastTick: now - SECOND,
        thresholdMs: THRESHOLD,
      }),
    ).toBe('stalled')
  })

  test('calls a suspend a suspend, however long the silence looks', () => {
    const now = 100_000_000
    expect(
      classifyTick({
        now,
        // Eight hours: a device that slept overnight.
        lastPing: now - 8 * 3600 * SECOND,
        lastTick: now - 8 * 3600 * SECOND,
        thresholdMs: THRESHOLD,
      }),
    ).toBe('resumed')
  })

  test('a late tick on a loaded device is not a suspend', () => {
    const now = 100_000
    expect(
      classifyTick({
        now,
        lastPing: now - 2 * SECOND,
        lastTick: now - 2 * SECOND,
        thresholdMs: THRESHOLD,
      }),
    ).toBe('ok')
  })

  test('a stall that starts right after a resume is still caught', () => {
    const resumedAt = 100_000
    // The tick after the resume is on schedule again, and the main
    // thread has been quiet since the moment it came back.
    expect(
      classifyTick({
        now: resumedAt + THRESHOLD,
        lastPing: resumedAt,
        lastTick: resumedAt + THRESHOLD - SECOND,
        thresholdMs: THRESHOLD,
      }),
    ).toBe('stalled')
  })

  test('fires exactly at the threshold, not a tick later', () => {
    const now = 100_000
    expect(
      classifyTick({
        now,
        lastPing: now - THRESHOLD,
        lastTick: now - SECOND,
        thresholdMs: THRESHOLD,
      }),
    ).toBe('stalled')
    expect(
      classifyTick({
        now,
        lastPing: now - THRESHOLD + 1,
        lastTick: now - SECOND,
        thresholdMs: THRESHOLD,
      }),
    ).toBe('ok')
  })
})
