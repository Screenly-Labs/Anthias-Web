import { describe, expect, test } from 'bun:test'

import { createAsset } from '../data/types.ts'
import {
  formatAssetDate,
  formatTimeOfDay,
  fromLocalInputValue,
  humanizeDuration,
  naturalDay,
  relativePhrase,
  schedulePills,
  scheduleWindow,
  toLocalInputValue,
} from './format.ts'

function local(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
): Date {
  return new Date(year, month - 1, day, hour, minute, 0, 0)
}

const NOW = local(2026, 8, 13, 12)

function scheduled(partial: Parameters<typeof createAsset>[0] = {}) {
  return createAsset({
    is_enabled: true,
    start_date: local(2026, 1, 1).toISOString(),
    end_date: local(2026, 12, 1).toISOString(),
    ...partial,
  })
}

describe('humanizeDuration', () => {
  test('uses the compact shorthand', () => {
    expect(humanizeDuration(42)).toBe('42s')
    expect(humanizeDuration(90)).toBe('1m 30s')
    expect(humanizeDuration(120)).toBe('2m')
    expect(humanizeDuration(3900)).toBe('1h 5m')
    expect(humanizeDuration(3600)).toBe('1h')
  })

  test('drops seconds once past an hour', () => {
    // 1h05m02s reads as a stopwatch otherwise.
    expect(humanizeDuration(3902)).toBe('1h 5m')
  })

  test('handles zero and junk', () => {
    expect(humanizeDuration(0)).toBe('0s')
    expect(humanizeDuration(-5)).toBe('0s')
    expect(humanizeDuration(null)).toBe('')
  })
})

describe('schedulePills', () => {
  test('collapses an unrestricted asset to one Everyday chip', () => {
    expect(schedulePills(scheduled(), true)).toEqual([
      { kind: 'all', label: 'Everyday' },
    ])
  })

  test('lists the days when the week is narrowed', () => {
    const pills = schedulePills(scheduled({ play_days: [1, 3, 5] }), true)
    expect(pills).toEqual([
      { kind: 'day', label: 'Mon' },
      { kind: 'day', label: 'Wed' },
      { kind: 'day', label: 'Fri' },
    ])
  })

  test('adds a time chip in the configured clock', () => {
    const asset = scheduled({
      play_time_from: '09:00:00',
      play_time_to: '17:30:00',
    })

    expect(schedulePills(asset, true).at(-1)).toEqual({
      kind: 'time',
      label: '9:00 – 17:30',
    })
    expect(schedulePills(asset, false).at(-1)).toEqual({
      kind: 'time',
      label: '9:00 AM – 5:30 PM',
    })
  })

  test('a full week with a time window drops the Everyday chip', () => {
    const pills = schedulePills(
      scheduled({ play_time_from: '09:00', play_time_to: '17:00' }),
      true,
    )
    expect(pills.map((pill) => pill.kind)).toEqual(['time'])
  })
})

describe('scheduleWindow', () => {
  test('reports a live asset with its remaining time', () => {
    const window = scheduleWindow(
      scheduled({ end_date: local(2026, 8, 20).toISOString() }),
      NOW,
    )

    expect(window.kind).toBe('live')
    expect(window.primary).toBe('Live · ends in 6 days')
  })

  test('calls a year-long window open-ended', () => {
    const window = scheduleWindow(
      scheduled({ end_date: local(2028, 1, 1).toISOString() }),
      NOW,
    )

    expect(window.primary).toBe('Live · open-ended')
  })

  test('a disabled asset says so regardless of dates', () => {
    const window = scheduleWindow(scheduled({ is_enabled: false }), NOW)
    expect(window).toMatchObject({ kind: 'disabled', primary: 'Disabled' })
  })

  test('distinguishes upcoming from expired', () => {
    expect(
      scheduleWindow(
        scheduled({
          start_date: local(2026, 8, 16).toISOString(),
          end_date: local(2026, 9, 1).toISOString(),
        }),
        NOW,
      ),
    // Noon on the 13th to midnight on the 16th is 2.5 days, and the
    // unit floors.
    ).toMatchObject({ kind: 'upcoming', primary: 'Starts in 2 days' })

    expect(
      scheduleWindow(
        scheduled({
          start_date: local(2026, 1, 1).toISOString(),
          end_date: local(2026, 8, 11).toISOString(),
        }),
        NOW,
      ),
    ).toMatchObject({ kind: 'expired', primary: 'Ended 2 days ago' })
  })

  test('flags an in-range asset that is off-window right now', () => {
    const window = scheduleWindow(
      scheduled({ play_time_from: '20:00', play_time_to: '22:00' }),
      NOW,
    )

    expect(window).toMatchObject({
      kind: 'scheduled',
      primary: 'Scheduled · off-window now',
    })
  })

  test('reports a missing window', () => {
    expect(scheduleWindow(createAsset(), NOW)).toMatchObject({
      kind: 'unknown',
      primary: 'No window',
    })
  })

  test('secondary line names nearby days and drops the current year', () => {
    const window = scheduleWindow(
      scheduled({
        start_date: local(2026, 8, 13, 1).toISOString(),
        end_date: local(2026, 9, 2).toISOString(),
      }),
      NOW,
    )

    expect(window.secondary).toBe('Today → September 2nd')
  })
})

describe('naturalDay', () => {
  test('names today, tomorrow and yesterday', () => {
    expect(naturalDay(local(2026, 8, 13, 23), NOW, true)).toBe('Today')
    expect(naturalDay(local(2026, 8, 14), NOW, true)).toBe('Tomorrow')
    expect(naturalDay(local(2026, 8, 12), NOW, true)).toBe('Yesterday')
  })

  test('uses ordinals, and the year when the range leaves it', () => {
    expect(naturalDay(local(2026, 8, 21), NOW, true)).toBe('August 21st')
    expect(naturalDay(local(2026, 8, 22), NOW, true)).toBe('August 22nd')
    expect(naturalDay(local(2026, 8, 23), NOW, true)).toBe('August 23rd')
    expect(naturalDay(local(2026, 8, 11), NOW, true)).toBe('August 11th')
    expect(naturalDay(local(2027, 3, 1), NOW, false)).toBe('March 1st, 2027')
  })
})

describe('relativePhrase', () => {
  test('scales the unit with the distance', () => {
    expect(relativePhrase(30_000, true)).toBe('in now')
    expect(relativePhrase(300_000, true)).toBe('in 5m')
    expect(relativePhrase(5 * 3600_000, false)).toBe('5h ago')
    expect(relativePhrase(86400_000, true)).toBe('in 1 day')
    expect(relativePhrase(3 * 86400_000, true)).toBe('in 3 days')
    expect(relativePhrase(60 * 86400_000, true)).toBe('in 2 months')
    expect(relativePhrase(800 * 86400_000, true)).toBe('in 2 years')
  })
})

describe('date and time formatting', () => {
  test('renders the configured date format', () => {
    const iso = local(2026, 8, 13, 14, 5).toISOString()

    expect(formatAssetDate(iso, 'mm/dd/yyyy', true)).toBe('08/13/2026 14:05:00')
    expect(formatAssetDate(iso, 'dd-mm-yyyy', true)).toBe('13-08-2026 14:05:00')
    expect(formatAssetDate(iso, 'yyyy.mm.dd', false)).toBe(
      '2026.08.13 02:05:00 PM',
    )
  })

  test('formats a time of day in both clocks', () => {
    expect(formatTimeOfDay('09:05:00', true)).toBe('9:05')
    expect(formatTimeOfDay('09:05:00', false)).toBe('9:05 AM')
    expect(formatTimeOfDay('00:30', false)).toBe('12:30 AM')
    expect(formatTimeOfDay('12:00', false)).toBe('12:00 PM')
    expect(formatTimeOfDay(null, true)).toBe('')
  })

  test('datetime-local values round-trip', () => {
    const iso = local(2026, 8, 13, 14, 5).toISOString()
    const value = toLocalInputValue(iso)

    expect(value).toBe('2026-08-13T14:05')
    expect(fromLocalInputValue(value)).toBe(iso)
    expect(fromLocalInputValue('')).toBeNull()
    expect(toLocalInputValue(null)).toBe('')
  })
})
