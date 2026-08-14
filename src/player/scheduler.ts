// Deciding what plays next.
//
// The state machine (index, counter, deadline, extraAsset, reverse) is
// load-bearing: a play-through survives a playlist refresh, shuffle
// reshuffles only at the end of a cycle, and a windowed playlist
// re-evaluates on a 60 second cap because day and time boundaries
// don't appear in the date fields.
//
// Staleness comes from the document's revision counter, which is bumped
// on every write.

import type { Asset, Settings } from '../data/types.ts'
import type { DocumentStore } from '../data/store.ts'
import { hasWindowFilter, isActive } from './activeWindow.ts'
import { debugLog } from '../lib/log.ts'
import { parseDate } from '../lib/time.ts'

/** Re-evaluate windowed playlists at most this often. */
export const WINDOWED_DEADLINE_CAP_SECONDS = 60

/** Shuffle reshuffles once a play-through has been counted this many
 * times. */
export const RESHUFFLE_AFTER_CYCLES = 5

export interface SchedulerSource {
  snapshot(): { assets: Asset[]; settings: Settings; revision: number }
  getAsset(assetId: string): Asset | undefined
}

export function storeSource(store: DocumentStore): SchedulerSource {
  return {
    snapshot: () => {
      const doc = store.get()
      return {
        assets: doc.assets,
        settings: doc.settings,
        revision: doc.revision,
      }
    },
    getAsset: (assetId) =>
      store.get().assets.find((asset) => asset.asset_id === assetId),
  }
}

export type Shuffle = <T>(items: T[]) => void

/** Fisher-Yates over crypto randomness. */
export const cryptoShuffle: Shuffle = (items) => {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const random = new Uint32Array(1)
    crypto.getRandomValues(random)
    const j = (random[0] ?? 0) % (i + 1)
    const a = items[i] as (typeof items)[number]
    const b = items[j] as (typeof items)[number]
    items[i] = b
    items[j] = a
  }
}

export type AssetList = {
  playlist: Asset[]
  deadline: Date | null
}

export function generateAssetList(
  assets: Asset[],
  settings: Settings,
  now: Date,
  shuffle: Shuffle = cryptoShuffle,
): AssetList {
  // Only enabled assets with both dates set take part, in play_order,
  // before activeness is evaluated.
  const candidates = assets
    .filter(
      (asset) =>
        asset.is_enabled &&
        asset.start_date !== null &&
        asset.end_date !== null,
    )
    .sort((a, b) => a.play_order - b.play_order)

  // Evaluated once against a shared `now` so the filter and the deadline
  // can't disagree about activeness.
  const activeFlags = candidates.map((asset) => isActive(asset, now))
  const playlist = candidates.filter((_asset, index) => activeFlags[index])

  if (settings.shuffle_playlist) shuffle(playlist)

  return { playlist, deadline: computeDeadline(candidates, activeFlags, now) }
}

/** Soonest future moment when the playlist might need re-evaluating.
 * Past boundaries are dropped, so an old start_date on an asset that is
 * currently blocked by its play_days doesn't pin the deadline to
 * "always overdue". */
export function computeDeadline(
  assets: Asset[],
  activeFlags: boolean[],
  now: Date,
): Date | null {
  const boundaries: number[] = []
  let hasWindowed = false

  assets.forEach((asset, index) => {
    const active = activeFlags[index] ?? false
    const boundary = parseDate(active ? asset.end_date : asset.start_date)
    if (boundary && boundary.getTime() > now.getTime()) {
      boundaries.push(boundary.getTime())
    }

    // The cap only matters inside the date range: a window can't change
    // activeness before start_date or after end_date.
    const start = parseDate(asset.start_date)
    const end = parseDate(asset.end_date)
    if (
      hasWindowFilter(asset) &&
      start &&
      end &&
      start.getTime() < now.getTime() &&
      now.getTime() < end.getTime()
    ) {
      hasWindowed = true
    }
  })

  if (hasWindowed) {
    boundaries.push(now.getTime() + WINDOWED_DEADLINE_CAP_SECONDS * 1000)
  }

  return boundaries.length ? new Date(Math.min(...boundaries)) : null
}

export type SchedulerOptions = {
  now?: () => Date
  shuffle?: Shuffle
}

export class Scheduler {
  #source: SchedulerSource
  #now: () => Date
  #shuffle: Shuffle

  assets: Asset[] = []
  counter = 0
  currentAssetId: string | null = null
  deadline: Date | null = null
  extraAsset: string | null = null
  index = 0
  reverse = false
  lastRevision = -1

  constructor(source: SchedulerSource, options: SchedulerOptions = {}) {
    this.#source = source
    this.#now = options.now ?? (() => new Date())
    this.#shuffle = options.shuffle ?? cryptoShuffle
    this.updatePlaylist()
  }

  /** Jump to a specific asset on the next call to next(). */
  navigateTo(assetId: string): void {
    this.extraAsset = assetId
  }

  /** Step backwards once. */
  stepBack(): void {
    this.reverse = true
  }

  next(): Asset | null {
    if (this.extraAsset !== null) {
      const asset = this.#source.getAsset(this.extraAsset)
      this.extraAsset = null
      if (asset && !asset.is_processing) {
        this.currentAssetId = asset.asset_id
        return asset
      }
    }

    this.refreshPlaylist()

    if (!this.assets.length) {
      this.currentAssetId = null
      return null
    }

    let index: number
    if (this.reverse) {
      index = mod(this.index - 2, this.assets.length)
      this.index = mod(this.index - 1, this.assets.length)
      this.reverse = false
    } else {
      index = this.index
      this.index = mod(this.index + 1, this.assets.length)
    }

    const settings = this.#source.snapshot().settings
    if (settings.shuffle_playlist && this.index === 0) this.counter += 1

    const current = this.assets[index] ?? null
    this.currentAssetId = current?.asset_id ?? null
    return current
  }

  refreshPlaylist(): void {
    const { settings, revision } = this.#source.snapshot()

    if (revision > this.lastRevision) {
      this.updatePlaylist()
      return
    }

    if (settings.shuffle_playlist && this.counter >= RESHUFFLE_AFTER_CYCLES) {
      // End-of-cycle reshuffle: the play-through is over, so taking a
      // freshly shuffled order disturbs nothing.
      this.updatePlaylist({ allowReshuffle: true })
      return
    }

    if (this.deadline && this.deadline.getTime() <= this.#now().getTime()) {
      this.updatePlaylist()
    }
  }

  updatePlaylist({ allowReshuffle = false } = {}): void {
    const { assets, settings, revision } = this.#source.snapshot()
    this.lastRevision = revision

    const { playlist, deadline } = generateAssetList(
      assets,
      settings,
      this.#now(),
      this.#shuffle,
    )

    if (settings.shuffle_playlist && !allowReshuffle) {
      // generateAssetList reshuffles on every call, so list equality
      // would always fail and would disrupt the play-through whenever
      // the 60 second cap fires. Compare membership only; real
      // reshuffles opt in via allowReshuffle.
      const currentIds = this.assets.map((asset) => asset.asset_id).sort()
      const newIds = playlist.map((asset) => asset.asset_id).sort()
      if (sameIds(currentIds, newIds)) {
        // Membership unchanged: keep the current order but adopt the
        // fresh objects so edits to duration, uri and friends take
        // effect on the next next().
        const byId = new Map(playlist.map((asset) => [asset.asset_id, asset]))
        this.assets = this.assets.map(
          (asset) => byId.get(asset.asset_id) ?? asset,
        )
        this.deadline = deadline
        return
      }
    } else if (
      sameAssets(playlist, this.assets) &&
      sameDeadline(deadline, this.deadline)
    ) {
      // Shuffle off: list equality is meaningful, so a no-op refresh
      // shouldn't disturb the current play-through.
      return
    }

    debugLog(
      'scheduler',
      `${playlist.length} of ${assets.length} asset(s) are due to play now` +
        (deadline
          ? `; next check at ${deadline.toLocaleString()}, when a schedule window opens or closes`
          : '; nothing is scheduled to change'),
    )

    this.assets = playlist
    this.deadline = deadline
    this.counter = 0
    // Keep the position in the playlist where possible, so appending an
    // asset doesn't restart the loop from the beginning.
    this.index = this.assets.length ? mod(this.index, this.assets.length) : 0
  }
}

function mod(value: number, length: number): number {
  return ((value % length) + length) % length
}

function sameIds(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

function sameAssets(a: Asset[], b: Asset[]): boolean {
  return a.length === b.length && JSON.stringify(a) === JSON.stringify(b)
}

function sameDeadline(a: Date | null, b: Date | null): boolean {
  if (a === null || b === null) return a === b
  return a.getTime() === b.getTime()
}
