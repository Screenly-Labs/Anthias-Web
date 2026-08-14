// Time helpers for scheduling.
//
// Play windows are evaluated in device local time. Times are stored as
// "HH:mm" or "HH:mm:ss" strings and compared as seconds since local
// midnight, which sidesteps building throwaway Date objects for every
// comparison and keeps overnight windows readable.

/** Seconds since local midnight, or null if the value isn't a time. */
export function parseTimeOfDay(value: string | null | undefined): number | null {
  if (!value) return null
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(value.trim())
  if (!match) return null

  const hours = Number(match[1])
  const minutes = Number(match[2])
  const seconds = Number(match[3] ?? '0')
  if (hours > 23 || minutes > 59 || seconds > 59) return null

  return hours * 3600 + minutes * 60 + seconds
}

export function secondsOfDay(date: Date): number {
  return date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds()
}

/** ISO weekday in local time: 1 = Monday .. 7 = Sunday, the same
 * numbering play_days uses. */
export function isoWeekday(date: Date): number {
  const day = date.getDay()
  return day === 0 ? 7 : day
}

/** The ISO weekday before `weekday`, wrapping Monday back to Sunday. */
export function previousWeekday(weekday: number): number {
  return weekday > 1 ? weekday - 1 : 7
}

/** Parse an ISO 8601 string, returning null for missing or invalid
 * values so callers can treat "no date" and "junk date" alike. */
export function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}
