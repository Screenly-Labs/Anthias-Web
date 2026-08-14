import { describe, expect, test } from 'bun:test'

import { createAsset, type Asset } from '../data/types.ts'
import { getPlayDays, hasWindowFilter, isActive } from './activeWindow.ts'

// 2026-08-13 is a Thursday (ISO weekday 4), 2026-08-14 a Friday (5),
// 2026-08-16 a Sunday (7). All dates are local, because play windows
// are evaluated in device local time.
const THURSDAY = 4
const FRIDAY = 5
const SUNDAY = 7

function local(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
): Date {
  return new Date(year, month - 1, day, hour, minute, 0, 0)
}

function scheduled(partial: Partial<Asset> = {}): Asset {
  return createAsset({
    is_enabled: true,
    start_date: local(2026, 1, 1).toISOString(),
    end_date: local(2027, 1, 1).toISOString(),
    ...partial,
  })
}

describe('getPlayDays', () => {
  test('falls back to every day for junk', () => {
    expect(getPlayDays(scheduled({ play_days: [] }))).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ])
    expect(
      getPlayDays(scheduled({ play_days: [0, 9] as number[] })),
    ).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(
      getPlayDays(scheduled({ play_days: 'nope' as unknown as number[] })),
    ).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  test('dedupes and sorts', () => {
    expect(getPlayDays(scheduled({ play_days: [5, 1, 5] }))).toEqual([1, 5])
  })
})

describe('hasWindowFilter', () => {
  test('is true when both time endpoints are set', () => {
    const asset = scheduled({
      play_time_from: '09:00:00',
      play_time_to: '17:00:00',
    })
    expect(hasWindowFilter(asset)).toBe(true)
  })

  test('treats a half-set time window as no filter', () => {
    const asset = scheduled({ play_time_from: '09:00:00' })
    expect(hasWindowFilter(asset)).toBe(false)
  })

  test('is true for a day subset', () => {
    expect(hasWindowFilter(scheduled({ play_days: [1, 2, 3] }))).toBe(true)
    expect(hasWindowFilter(scheduled())).toBe(false)
  })
})

describe('isActive date range', () => {
  const now = local(2026, 8, 13, 12)

  test('requires is_enabled and both dates', () => {
    expect(isActive(scheduled({ is_enabled: false }), now)).toBe(false)
    expect(isActive(scheduled({ start_date: null }), now)).toBe(false)
    expect(isActive(scheduled({ end_date: null }), now)).toBe(false)
  })

  test('is strict at both boundaries', () => {
    const asset = scheduled({
      start_date: local(2026, 8, 13, 12).toISOString(),
      end_date: local(2026, 8, 13, 18).toISOString(),
    })

    expect(isActive(asset, local(2026, 8, 13, 12))).toBe(false)
    expect(isActive(asset, local(2026, 8, 13, 18))).toBe(false)
    expect(isActive(asset, local(2026, 8, 13, 15))).toBe(true)
  })
})

describe('isActive day filter', () => {
  test('plays only on listed days', () => {
    const asset = scheduled({ play_days: [THURSDAY] })

    expect(isActive(asset, local(2026, 8, 13, 12))).toBe(true)
    expect(isActive(asset, local(2026, 8, 14, 12))).toBe(false)
  })

  test('ignores the day filter when it lists every day', () => {
    const asset = scheduled({ play_days: [1, 2, 3, 4, 5, 6, 7] })
    expect(isActive(asset, local(2026, 8, 16, 12))).toBe(true)
  })
})

describe('isActive time window', () => {
  const asset = scheduled({
    play_time_from: '09:00:00',
    play_time_to: '17:00:00',
  })

  test('includes the start and excludes the end', () => {
    expect(isActive(asset, local(2026, 8, 13, 9))).toBe(true)
    expect(isActive(asset, local(2026, 8, 13, 16))).toBe(true)
    expect(isActive(asset, local(2026, 8, 13, 17))).toBe(false)
    expect(isActive(asset, local(2026, 8, 13, 8))).toBe(false)
  })

  test('combines with the day filter', () => {
    const weekdayOnly = scheduled({
      play_days: [THURSDAY],
      play_time_from: '09:00:00',
      play_time_to: '17:00:00',
    })

    expect(isActive(weekdayOnly, local(2026, 8, 13, 12))).toBe(true)
    expect(isActive(weekdayOnly, local(2026, 8, 14, 12))).toBe(false)
  })

  test('a half-set window behaves as no time filter', () => {
    const halfSet = scheduled({ play_time_from: '09:00:00' })
    expect(isActive(halfSet, local(2026, 8, 13, 3))).toBe(true)
  })
})

describe('isActive overnight window', () => {
  // 22:00 -> 06:00, listed on Thursday. play_days refers to the day the
  // window starts on, so the Friday morning tail belongs to Thursday.
  const asset = scheduled({
    play_days: [THURSDAY],
    play_time_from: '22:00:00',
    play_time_to: '06:00:00',
  })

  test('plays after the start on a listed day', () => {
    expect(isActive(asset, local(2026, 8, 13, 23))).toBe(true)
  })

  test('plays into the following morning', () => {
    expect(isActive(asset, local(2026, 8, 14, 5))).toBe(true)
  })

  test('does not play the morning of the listed day', () => {
    expect(isActive(asset, local(2026, 8, 13, 5))).toBe(false)
  })

  test('does not play outside the window at all', () => {
    expect(isActive(asset, local(2026, 8, 13, 12))).toBe(false)
    expect(isActive(asset, local(2026, 8, 14, 7))).toBe(false)
  })

  test('wraps Monday back to Sunday for the tail', () => {
    const sundayNight = scheduled({
      play_days: [SUNDAY],
      play_time_from: '22:00:00',
      play_time_to: '06:00:00',
    })

    // Monday 2026-08-17, 05:00 belongs to Sunday's window.
    expect(isActive(sundayNight, local(2026, 8, 17, 5))).toBe(true)
    expect(isActive(sundayNight, local(2026, 8, 17, 23))).toBe(false)
  })

  test('a Friday-listed overnight window ignores Thursday night', () => {
    const fridayNight = scheduled({
      play_days: [FRIDAY],
      play_time_from: '22:00:00',
      play_time_to: '06:00:00',
    })

    expect(isActive(fridayNight, local(2026, 8, 13, 23))).toBe(false)
    expect(isActive(fridayNight, local(2026, 8, 14, 23))).toBe(true)
  })
})
