// The shape of everything stored.
//
// Durations are SECONDS. play_days is ISO weekday, 1 = Monday .. 7 = Sunday.

export const ALL_DAYS: readonly number[] = [1, 2, 3, 4, 5, 6, 7]

/** Upper bound for metadata.refresh_interval_s. 24h acts as a
 * units-mistake guard. */
export const REFRESH_INTERVAL_S_MAX = 86400

/** What an installed signage app records on its asset. The values, not
 * just the finished launch URL, are what let the edit form reopen the
 * exact configuration the operator last saw. */
export type AssetAppMetadata = {
  id: string
  manifest_url: string
  manifest_version: string
  values: Record<string, unknown>
}

export type AssetMetadata = {
  refresh_interval_s?: number
  app?: AssetAppMetadata
  [key: string]: unknown
}

export type Asset = {
  asset_id: string
  name: string | null
  /** `${base}media/<asset_id>.<ext>` for uploads, or an http(s) URL. */
  uri: string | null
  /** Dedupe key, not an integrity hash. SHA-256 of the whole file up to
   * 16 MB, and of the size plus a head and tail sample above that (see
   * media/checksum.ts). */
  checksum: string | null
  mimetype: string | null
  /** ISO 8601. */
  start_date: string | null
  end_date: string | null
  /** Seconds. Null means "use the default_duration setting". */
  duration: number | null
  is_enabled: boolean
  /** True while the upload worker is still probing the file. */
  is_processing: boolean
  nocache: boolean
  play_order: number
  skip_asset_check: boolean
  /** ISO weekdays, 1..7. */
  play_days: number[]
  /** "HH:mm:ss" local time. */
  play_time_from: string | null
  play_time_to: string | null
  metadata: AssetMetadata
}

/** Everything the operator can configure. Settings that only mean
 * something on a Linux box (audio output, TLS verification, resolution,
 * auth backend) have no equivalent here. */
export type Settings = {
  player_name: string
  /** 0, 90, 180 or 270. Applied as a CSS transform. */
  screen_rotation: number
  shuffle_playlist: boolean
  /** Seconds. */
  default_duration: number
  /** Seconds. */
  default_streaming_duration: number
  show_splash: boolean
  use_24_hour_clock: boolean
  date_format: string
  debug_logging: boolean
  audio_muted: boolean
  /** Null disables the gate on the management route. */
  manage_pin: string | null
  /** Stops the daily anonymous usage event (platform/analytics.ts).
   * Same name and meaning as in Anthias's anthias.conf. */
  analytics_opt_out: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  player_name: '',
  screen_rotation: 0,
  shuffle_playlist: false,
  default_duration: 10,
  default_streaming_duration: 300,
  show_splash: true,
  use_24_hour_clock: false,
  date_format: 'mm/dd/yyyy',
  debug_logging: false,
  audio_muted: true,
  manage_pin: null,
  // Off unless the build says otherwise, as in Anthias.
  analytics_opt_out: import.meta.env.VITE_ANALYTICS_OPT_OUT === 'true',
}

export type PlaybackError = {
  /** Epoch millis. */
  at: number
  asset_id: string | null
  kind: 'decode' | 'network' | 'stall' | 'load' | 'unknown'
  message: string
}

/** Keeps the error log from growing without bound in a device that runs
 * for a year. Oldest entries fall off the front. */
export const MAX_ERRORS = 200

export const DOCUMENT_VERSION = 1

export type AnthiasDb = {
  version: number
  /** Bumped on every write. The scheduler watches this to notice that
   * the playlist it is holding has gone stale. */
  revision: number
  assets: Asset[]
  settings: Settings
  errors: PlaybackError[]
}

export function createDocument(): AnthiasDb {
  return {
    version: DOCUMENT_VERSION,
    revision: 0,
    assets: [],
    settings: { ...DEFAULT_SETTINGS },
    errors: [],
  }
}

export function createAsset(partial: Partial<Asset> = {}): Asset {
  return {
    asset_id: crypto.randomUUID().replace(/-/g, ''),
    name: null,
    uri: null,
    checksum: null,
    mimetype: null,
    start_date: null,
    end_date: null,
    duration: null,
    is_enabled: false,
    is_processing: false,
    nocache: false,
    play_order: 0,
    skip_asset_check: false,
    play_days: [...ALL_DAYS],
    play_time_from: null,
    play_time_to: null,
    metadata: {},
    ...partial,
  }
}
