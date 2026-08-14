// Whether an asset is playable right now: its date range, its play
// days and its time-of-day window.
//
// Behaviour is deliberately identical, including the parts that look
// odd: the date range is compared strictly (start < now < end), a
// partial time window counts as no window at all, and an overnight
// window's play_days refers to the day it starts on.

import { ALL_DAYS, type Asset } from '../data/types.ts'
import {
  isoWeekday,
  parseDate,
  parseTimeOfDay,
  previousWeekday,
  secondsOfDay,
} from '../lib/time.ts'

/** Normalise play_days: bad input falls back to every day, and the
 * result is deduped and sorted.
 * The UI validates on write, but a restored backup or a hand-edited
 * document could still carry junk. */
export function getPlayDays(asset: Asset): number[] {
  const value = asset.play_days
  if (!Array.isArray(value)) return [...ALL_DAYS]
  if (!value.every((day) => Number.isInteger(day) && day >= 1 && day <= 7)) {
    return [...ALL_DAYS]
  }

  const deduped = [...new Set(value)].sort((a, b) => a - b)
  return deduped.length ? deduped : [...ALL_DAYS]
}

/** True when the asset carries a day-of-week or time-of-day filter.
 * Those transitions never show up in start_date / end_date, which is
 * why the scheduler polls while one is in range. */
export function hasWindowFilter(asset: Asset): boolean {
  const from = parseTimeOfDay(asset.play_time_from)
  const to = parseTimeOfDay(asset.play_time_to)
  if (from !== null && to !== null) return true

  const days = getPlayDays(asset)
  return days.length !== ALL_DAYS.length
}

export function isActive(asset: Asset, now: Date): boolean {
  if (!asset.is_enabled) return false

  const start = parseDate(asset.start_date)
  const end = parseDate(asset.end_date)
  if (!start || !end) return false
  if (!(start.getTime() < now.getTime() && now.getTime() < end.getTime())) {
    return false
  }

  return matchesPlayWindow(asset, now)
}

/** Day-of-week and time-of-day filter, evaluated in local time. With no
 * window fields set this is a no-op. */
export function matchesPlayWindow(asset: Asset, now: Date): boolean {
  const weekday = isoWeekday(now)
  const days = getPlayDays(asset)

  const from = parseTimeOfDay(asset.play_time_from)
  const to = parseTimeOfDay(asset.play_time_to)
  if (from === null || to === null) return days.includes(weekday)

  const current = secondsOfDay(now)

  if (from <= to) {
    if (!days.includes(weekday)) return false
    return from <= current && current < to
  }

  // Overnight: [from, 24:00) on day D plus [00:00, to) on day D+1.
  // play_days lists the D side.
  if (current >= from) return days.includes(weekday)
  if (current < to) return days.includes(previousWeekday(weekday))
  return false
}
