// What the schedule table says: the pill kinds, the relative phrases
// and the duration shorthand.
//
// Pure functions, so the wording is tested directly rather than through
// a rendered table.

import { getPlayDays, isActive } from '../player/activeWindow.ts'
import { parseDate, parseTimeOfDay } from '../lib/time.ts'
import type { Asset } from '../data/types.ts'

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

/** The date_format choices the Settings page offers, mapped to the
 * parts needed to render them. */
export const DATE_FORMATS = [
  'mm/dd/yyyy',
  'dd/mm/yyyy',
  'yyyy/mm/dd',
  'mm-dd-yyyy',
  'dd-mm-yyyy',
  'yyyy-mm-dd',
  'mm.dd.yyyy',
  'dd.mm.yyyy',
  'yyyy.mm.dd',
] as const

export type SchedulePill = {
  kind: 'all' | 'day' | 'time'
  label: string
}

/** A full week with no time window collapses to a single "Everyday"
 * chip rather than seven day chips. */
export function schedulePills(asset: Asset, use24Hour: boolean): SchedulePill[] {
  const pills: SchedulePill[] = []
  const days = getPlayDays(asset)
  const fullWeek = days.length === 7

  const from = asset.play_time_from
  const to = asset.play_time_to
  const hasWindow = Boolean(from && to)

  if (!fullWeek && days.length) {
    for (const day of days) {
      pills.push({ kind: 'day', label: DAY_LABELS[day - 1] ?? '' })
    }
  } else if (!hasWindow) {
    pills.push({ kind: 'all', label: 'Everyday' })
  }

  if (hasWindow) {
    pills.push({
      kind: 'time',
      label: `${formatTimeOfDay(from, use24Hour)} – ${formatTimeOfDay(
        to,
        use24Hour,
      )}`,
    })
  }

  return pills
}

export type ScheduleWindow = {
  kind: 'live' | 'upcoming' | 'expired' | 'scheduled' | 'disabled' | 'unknown'
  primary: string
  secondary: string
}

/** A relative phrase plus a compact absolute range, with a kind the row
 * colour-codes from. */
export function scheduleWindow(asset: Asset, now: Date): ScheduleWindow {
  const start = parseDate(asset.start_date)
  const end = parseDate(asset.end_date)
  if (!start || !end) {
    return { kind: 'unknown', primary: 'No window', secondary: '' }
  }

  const sameYear =
    start.getFullYear() === end.getFullYear() &&
    end.getFullYear() === now.getFullYear()
  const secondary = `${naturalDay(start, now, sameYear)} → ${naturalDay(
    end,
    now,
    sameYear,
  )}`

  if (!asset.is_enabled) {
    return { kind: 'disabled', primary: 'Disabled', secondary }
  }

  if (now < start) {
    return {
      kind: 'upcoming',
      primary: phrase(start.getTime() - now.getTime(), 'Starts soon', 'Starts', true),
      secondary,
    }
  }

  if (now > end) {
    return {
      kind: 'expired',
      primary: phrase(now.getTime() - end.getTime(), 'Just ended', 'Ended', false),
      secondary,
    }
  }

  if (!isActive(asset, now)) {
    return {
      kind: 'scheduled',
      primary: 'Scheduled · off-window now',
      secondary,
    }
  }

  const remaining = end.getTime() - now.getTime()
  const primary =
    remaining >= 365 * 86400_000
      ? 'Live · open-ended'
      : `Live · ends ${relativePhrase(remaining, true)}`
  return { kind: 'live', primary, secondary }
}

function phrase(
  deltaMs: number,
  soonLabel: string,
  verb: string,
  future: boolean,
): string {
  if (deltaMs < 3600_000) return soonLabel
  return `${verb} ${relativePhrase(deltaMs, future)}`
}

/** 'in 3 days', '2 days ago', 'in 5h'. */
export function relativePhrase(deltaMs: number, future: boolean): string {
  const seconds = Math.floor(deltaMs / 1000)
  let unit: string

  if (seconds < 60) unit = 'now'
  else if (seconds < 3600) unit = `${Math.floor(seconds / 60)}m`
  else if (seconds < 86400) unit = `${Math.floor(seconds / 3600)}h`
  else if (seconds < 86400 * 30) unit = plural(Math.floor(seconds / 86400), 'day')
  else if (seconds < 86400 * 365)
    unit = plural(Math.floor(seconds / (86400 * 30)), 'month')
  else unit = plural(Math.floor(seconds / (86400 * 365)), 'year')

  return future ? `in ${unit}` : `${unit} ago`
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

/** Today, tomorrow and yesterday are named; everything else falls back
 * to "August 13th", with the year appended when the range crosses out
 * of the current year. */
export function naturalDay(value: Date, now: Date, sameYear: boolean): string {
  const days = calendarDayDelta(value, now)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'

  const month = MONTHS[value.getMonth()]
  const day = `${value.getDate()}${ordinal(value.getDate())}`
  return sameYear
    ? `${month} ${day}`
    : `${month} ${day}, ${value.getFullYear()}`
}

function calendarDayDelta(value: Date, now: Date): number {
  const a = new Date(value.getFullYear(), value.getMonth(), value.getDate())
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((a.getTime() - b.getTime()) / 86400_000)
}

function ordinal(day: number): string {
  if (day % 100 >= 11 && day % 100 <= 13) return 'th'
  switch (day % 10) {
    case 1:
      return 'st'
    case 2:
      return 'nd'
    case 3:
      return 'rd'
    default:
      return 'th'
  }
}

/** '42s', '1m 30s', '1h 5m'. Seconds are dropped once the value
 * reaches an hour. */
export function humanizeDuration(value: number | null): string {
  // Number(null) is 0, which would render a confident "0s" for an asset
  // that simply has no duration set.
  if (value === null || value === undefined) return ''

  const total = Math.trunc(Number(value))
  if (!Number.isFinite(total)) return ''
  if (total <= 0) return '0s'

  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60

  if (hours) return minutes ? `${hours}h ${minutes}m` : `${hours}h`
  if (minutes) return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`
  return `${seconds}s`
}

/** "HH:mm[:ss]" rendered in the operator's configured clock. */
export function formatTimeOfDay(
  value: string | null,
  use24Hour: boolean,
): string {
  const seconds = parseTimeOfDay(value)
  if (seconds === null) return ''

  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const padded = String(minutes).padStart(2, '0')

  if (use24Hour) return `${hours}:${padded}`

  const suffix = hours < 12 ? 'AM' : 'PM'
  const hour12 = hours % 12 === 0 ? 12 : hours % 12
  return `${hour12}:${padded} ${suffix}`
}

/** The configured date format plus a clock. */
export function formatAssetDate(
  iso: string | null,
  dateFormat: string,
  use24Hour: boolean,
): string {
  const date = parseDate(iso)
  if (!date) return ''

  const yyyy = String(date.getFullYear())
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')

  const separator = dateFormat.includes('-')
    ? '-'
    : dateFormat.includes('.')
      ? '.'
      : '/'
  const order = dateFormat.replace(/[-./]/g, '')
  const datePart =
    order === 'yyyymmdd'
      ? [yyyy, mm, dd].join(separator)
      : order === 'ddmmyyyy'
        ? [dd, mm, yyyy].join(separator)
        : [mm, dd, yyyy].join(separator)

  const hours = date.getHours()
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const secs = String(date.getSeconds()).padStart(2, '0')

  if (use24Hour) {
    return `${datePart} ${String(hours).padStart(2, '0')}:${minutes}:${secs}`
  }

  const suffix = hours < 12 ? 'AM' : 'PM'
  const hour12 = hours % 12 === 0 ? 12 : hours % 12
  return `${datePart} ${String(hour12).padStart(2, '0')}:${minutes}:${secs} ${suffix}`
}

/** The value an <input type="datetime-local"> wants, in local time. */
export function toLocalInputValue(iso: string | null): string {
  const date = parseDate(iso)
  if (!date) return ''
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** The inverse: a datetime-local value back to an ISO instant. */
export function fromLocalInputValue(value: string): string | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export const DAY_NAMES = DAY_LABELS
