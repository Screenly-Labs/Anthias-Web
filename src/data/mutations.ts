// Pure document mutations.
//
// Every write in the app is one of these functions applied to a draft.
// Keeping them free of OPFS, promises and the store means the rules that
// matter (play_order compaction, the error cap, validation) are testable
// without a browser, and the repository layer above stays a thin
// wrapper.

import { parseTimeOfDay } from '../lib/time.ts'
import { checkAssetUri } from './uri.ts'
import {
  ALL_DAYS,
  MAX_ERRORS,
  REFRESH_INTERVAL_S_MAX,
  type AnthiasDb,
  type Asset,
  type PlaybackError,
  type Settings,
} from './types.ts'

export type AssetPatch = Partial<Omit<Asset, 'asset_id'>>

export class ValidationError extends Error {
  readonly field: string

  constructor(field: string, message: string) {
    super(message)
    this.name = 'ValidationError'
    this.field = field
  }
}

/** Appends to the end of the playlist: play_order becomes max + 1. */
export function addAsset(draft: AnthiasDb, asset: Asset): Asset {
  validate(asset)
  const maxOrder = draft.assets.reduce(
    (max, item) => Math.max(max, item.play_order),
    -1,
  )
  const created = { ...asset, play_order: maxOrder + 1 }
  draft.assets.push(created)
  return created
}

export function patchAsset(
  draft: AnthiasDb,
  assetId: string,
  patch: AssetPatch,
): Asset {
  const index = draft.assets.findIndex((asset) => asset.asset_id === assetId)
  if (index === -1) throw new ValidationError('asset_id', 'Unknown asset')

  const current = draft.assets[index]!
  const next = { ...current, ...patch, asset_id: current.asset_id }
  validate(next)
  draft.assets[index] = next
  return next
}

/** Removes the record and returns its uri so the caller can delete the
 * backing file. Order is deliberate: the record goes first, so a failure
 * to delete the file leaves an orphan (which the boot sweep collects)
 * rather than a playlist entry pointing at nothing. */
export function removeAsset(draft: AnthiasDb, assetId: string): string | null {
  const index = draft.assets.findIndex((asset) => asset.asset_id === assetId)
  if (index === -1) return null

  const [removed] = draft.assets.splice(index, 1)
  compactPlayOrder(draft)
  return removed?.uri ?? null
}

/** Applies an explicit order. Ids missing from the list keep their
 * relative position at the end, so a stale drag-and-drop payload can't
 * silently drop assets. */
export function reorderAssets(draft: AnthiasDb, orderedIds: string[]): void {
  const byId = new Map(draft.assets.map((asset) => [asset.asset_id, asset]))
  const ordered: Asset[] = []

  for (const id of orderedIds) {
    const asset = byId.get(id)
    if (asset) {
      ordered.push(asset)
      byId.delete(id)
    }
  }
  for (const asset of draft.assets) {
    if (byId.has(asset.asset_id)) ordered.push(asset)
  }

  draft.assets = ordered
  renumber(draft)
}

/** Renumbers play_order to 0..n-1, taking the existing play_order as the
 * intended order. Used after a removal or a direct edit left gaps; a
 * reorder renumbers by array position instead. */
export function compactPlayOrder(draft: AnthiasDb): void {
  draft.assets.sort((a, b) => a.play_order - b.play_order)
  renumber(draft)
}

/** Renumbers play_order from the current array position. */
function renumber(draft: AnthiasDb): void {
  draft.assets.forEach((asset, index) => {
    asset.play_order = index
  })
}

export function updateSettings(
  draft: AnthiasDb,
  patch: Partial<Settings>,
): Settings {
  const next = { ...draft.settings, ...patch }

  if (next.default_duration < 1) {
    throw new ValidationError('default_duration', 'Must be at least 1 second')
  }
  if (next.default_streaming_duration < 1) {
    throw new ValidationError(
      'default_streaming_duration',
      'Must be at least 1 second',
    )
  }
  if (![0, 90, 180, 270].includes(next.screen_rotation)) {
    throw new ValidationError('screen_rotation', 'Must be 0, 90, 180 or 270')
  }

  draft.settings = next
  return next
}

/** Oldest entries fall off the front, so a device that runs for a year
 * doesn't grow an unbounded log. */
export function appendError(draft: AnthiasDb, error: PlaybackError): void {
  draft.errors.push(error)
  if (draft.errors.length > MAX_ERRORS) {
    draft.errors.splice(0, draft.errors.length - MAX_ERRORS)
  }
}

export function clearErrors(draft: AnthiasDb): void {
  draft.errors = []
}

/** Shared validation for create and update. */
export function validate(asset: Asset): void {
  if (asset.start_date && asset.end_date) {
    const start = Date.parse(asset.start_date)
    const end = Date.parse(asset.end_date)
    if (Number.isNaN(start)) {
      throw new ValidationError('start_date', 'Not a valid date')
    }
    if (Number.isNaN(end)) {
      throw new ValidationError('end_date', 'Not a valid date')
    }
    if (start > end) {
      throw new ValidationError('start_date', 'Start date is after end date')
    }
  }

  if (!Array.isArray(asset.play_days)) {
    throw new ValidationError('play_days', 'Must be a list of ISO weekdays')
  }
  for (const day of asset.play_days) {
    if (!Number.isInteger(day) || day < 1 || day > 7) {
      throw new ValidationError(
        'play_days',
        'Days must be integers 1 (Monday) to 7 (Sunday)',
      )
    }
  }

  const hasFrom = Boolean(asset.play_time_from)
  const hasTo = Boolean(asset.play_time_to)
  if (hasFrom !== hasTo) {
    // A half-set window would be read as no window at all. Rejecting it
    // on write keeps the document honest about what will play.
    throw new ValidationError(
      'play_time_from',
      'Set both ends of the time window, or neither',
    )
  }
  // Same argument for unparseable times: the scheduler would treat
  // "banana" as no filter and play the asset around the clock, which is
  // not what the operator asked for.
  if (hasFrom && parseTimeOfDay(asset.play_time_from) === null) {
    throw new ValidationError('play_time_from', 'Not a valid time of day')
  }
  if (hasTo && parseTimeOfDay(asset.play_time_to) === null) {
    throw new ValidationError('play_time_to', 'Not a valid time of day')
  }

  const refresh = asset.metadata.refresh_interval_s
  if (refresh !== undefined) {
    if (
      !Number.isInteger(refresh) ||
      refresh < 0 ||
      refresh > REFRESH_INTERVAL_S_MAX
    ) {
      throw new ValidationError(
        'refresh_interval_s',
        `Must be an integer between 0 and ${REFRESH_INTERVAL_S_MAX}`,
      )
    }
  }

  if (asset.duration !== null && asset.duration <= 0) {
    throw new ValidationError('duration', 'Duration must be positive')
  }

  if (asset.uri) {
    const check = checkAssetUri(asset.uri)
    if (!check.ok) throw new ValidationError('uri', check.reason)
  }
}

/** Days normalised for storage: sorted, deduped, all-days when empty. */
export function normalisePlayDays(days: number[]): number[] {
  const deduped = [...new Set(days)].sort((a, b) => a - b)
  return deduped.length ? deduped : [...ALL_DAYS]
}
