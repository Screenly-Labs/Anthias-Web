// Types and storage helpers shared by the extension's three contexts.

export const STORAGE_KEY = 'anthias-web.config'
export const HEARTBEAT_PORT = 'anthias-web.heartbeat'

/** The page and the content script talk over window.postMessage, so
 * every message carries this marker: the player's own origin is the
 * only sender the bridge listens to, and other extensions or embedded
 * pages must not be able to impersonate it. */
export const PAGE_MESSAGE = 'anthias-web'

export type Config = {
  /** Manual override for the player URL. Normally empty: the extension
   * learns the player's address when the page announces itself, so
   * there is nothing to configure. Set it only when the player has to
   * be opened before it has ever run on this device. */
  playerUrl: string
  /** Open the player automatically when the browser starts. */
  launchOnStartup: boolean
  /** Reopen the window if it is closed, and navigate back if the tab
   * leaves the player's origin. */
  keepOpen: boolean
  /** Strip framing headers so arbitrary sites render in an iframe. */
  unblockFraming: boolean
  /** Reload, then recreate the window, when the heartbeat stops. */
  watchdog: boolean
}

export const DEFAULT_CONFIG: Config = {
  playerUrl: '',
  launchOnStartup: true,
  keepOpen: true,
  unblockFraming: true,
  watchdog: true,
}

export async function readConfig(): Promise<Config> {
  const stored = await chrome.storage.local.get(STORAGE_KEY)
  return { ...DEFAULT_CONFIG, ...(stored[STORAGE_KEY] ?? {}) }
}

export async function writeConfig(config: Config): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: config })
}

/** The origin of the configured player URL, or null when it is unset or
 * unparseable. Everything the extension does is scoped to this. */
export function originOf(playerUrl: string): string | null {
  try {
    return new URL(playerUrl).origin
  } catch {
    return null
  }
}

/** Recovery events, kept so the page can show them in System info
 * rather than a restart loop being invisible. */
export type RecoveryEvent = {
  at: number
  action: 'asset-restart' | 'reload' | 'recreate' | 'restart'
  gapMs: number
}

/** The player URL the extension learned by being talked to. */
export const DETECTED_KEY = 'anthias-web.detected'

export async function readDetectedUrl(): Promise<string> {
  const stored = await chrome.storage.local.get(DETECTED_KEY)
  return (stored[DETECTED_KEY] as string | undefined) ?? ''
}

export async function writeDetectedUrl(url: string): Promise<void> {
  await chrome.storage.local.set({ [DETECTED_KEY]: url })
}

/** The address the extension acts on: a manual override when one is
 * set, otherwise whatever announced itself last. */
export function resolvePlayerUrl(config: Config, detected: string): string {
  return config.playerUrl || detected
}

export const RECOVERY_KEY = 'anthias-web.recovery'
export const MAX_RECOVERY_EVENTS = 50

export async function recordRecovery(event: RecoveryEvent): Promise<void> {
  const stored = await chrome.storage.local.get(RECOVERY_KEY)
  const events = (stored[RECOVERY_KEY] as RecoveryEvent[] | undefined) ?? []
  events.push(event)
  await chrome.storage.local.set({
    [RECOVERY_KEY]: events.slice(-MAX_RECOVERY_EVENTS),
  })
}
