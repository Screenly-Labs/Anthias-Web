// Launch, supervise, unblock.
//
// The extension exists to do the three things a page cannot do for
// itself, and it runs out of process, which is the point: it is still
// alive when the page is not.

import {
  DEFAULT_CONFIG,
  HEARTBEAT_PORT,
  STORAGE_KEY,
  originOf,
  readConfig,
  readDetectedUrl,
  recordRecovery,
  resolvePlayerUrl,
  writeDetectedUrl,
  type Config,
} from './shared.ts'

/** No heartbeat for this long and the escalation ladder starts. */
const STALE_MS = 45_000
/** Backstop for when the MV3 service worker is idled out between
 * heartbeats. Alarms are the only timer that survives that. */
const ALARM_NAME = 'anthias-web.watch'
const ALARM_PERIOD_MINUTES = 1

const FRAMING_HEADERS = [
  'x-frame-options',
  'content-security-policy',
  'content-security-policy-report-only',
  'x-webkit-csp',
  'x-content-security-policy',
]

const RULE_ID = 1

type State = {
  lastBeat: number
  tabId: number | null
  windowId: number | null
  /** How far up the ladder the current outage has climbed. */
  step: 0 | 1 | 2 | 3
}

const state: State = {
  lastBeat: 0,
  tabId: null,
  windowId: null,
  step: 0,
}

chrome.runtime.onInstalled.addListener(() => {
  void configure()
})

chrome.runtime.onStartup.addListener(() => {
  void configure().then(() => launchIfWanted())
})

chrome.storage.onChanged.addListener((changes) => {
  if (changes[STORAGE_KEY]) void configure()
})

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) void checkHealth()
})

/** The page's heartbeat arrives through the content-script bridge. */
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== HEARTBEAT_PORT) return

  const tabId = port.sender?.tab?.id ?? null
  state.tabId = tabId
  state.windowId = port.sender?.tab?.windowId ?? null
  state.lastBeat = Date.now()
  state.step = 0

  // Only the player speaks this protocol, so being spoken to is how the
  // extension finds out where it lives. No configuration, and the
  // framing rules follow the player rather than a typed-in guess.
  const senderUrl = port.sender?.tab?.url ?? port.sender?.url ?? ''
  if (senderUrl) void learnPlayer(senderUrl)

  port.onMessage.addListener(() => {
    state.lastBeat = Date.now()
    state.step = 0
  })

  port.onDisconnect.addListener(() => {
    // The tab went away. Leave lastBeat alone so the watchdog treats
    // this as an outage rather than a clean shutdown.
    if (state.tabId === tabId) state.tabId = null
  })
})

async function learnPlayer(url: string): Promise<void> {
  const origin = originOf(url)
  if (!origin) return

  const known = await readDetectedUrl()
  if (originOf(known) === origin) return

  await writeDetectedUrl(url)
  await configure()
}

async function playerUrl(): Promise<string> {
  return resolvePlayerUrl(await readConfig(), await readDetectedUrl())
}

async function configure(): Promise<void> {
  const config = await readConfig()
  const url = await playerUrl()
  await applyFramingRules(config, url)

  await chrome.alarms.clear(ALARM_NAME)
  if (config.watchdog && url) {
    await chrome.alarms.create(ALARM_NAME, {
      periodInMinutes: ALARM_PERIOD_MINUTES,
    })
  }
}

/** Removing framing headers is what makes web assets work. Scoped to
 * the player's origin as the initiator, so the extension doesn't
 * loosen every other tab on the machine. */
async function applyFramingRules(
  config: Config,
  url: string,
): Promise<void> {
  const origin = originOf(url)
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [RULE_ID],
  })

  if (!config.unblockFraming || !origin) return

  const domain = new URL(origin).hostname
  await chrome.declarativeNetRequest.updateDynamicRules({
    addRules: [
      {
        id: RULE_ID,
        priority: 1,
        action: {
          type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
          responseHeaders: FRAMING_HEADERS.map((header) => ({
            header,
            operation:
              'remove' as chrome.declarativeNetRequest.HeaderOperation,
          })),
        },
        condition: {
          resourceTypes: [
            'sub_frame' as chrome.declarativeNetRequest.ResourceType,
          ],
          // initiatorDomains is domain-only: an origin shared with
          // other projects shares this loosening with them.
          initiatorDomains: [domain],
        },
      },
    ],
  })
}

async function launchIfWanted(): Promise<void> {
  const config = await readConfig()
  const url = await playerUrl()
  // Nothing to open on a device where the player has never run and no
  // override was set. It will be learned the first time it does.
  if (!config.launchOnStartup || !url) return
  await openPlayer(url)
}

async function openPlayer(url: string): Promise<void> {
  const existing = await findPlayerTab(url)
  if (existing?.id !== undefined) {
    // Already running, which is the normal case in a ChromeOS kiosk
    // session where the OS launched the PWA. Supervise, don't duplicate.
    state.tabId = existing.id
    state.windowId = existing.windowId ?? null
    return
  }

  const created = await chrome.windows.create({ url, state: 'fullscreen' })
  state.windowId = created?.id ?? null
  state.tabId = created?.tabs?.[0]?.id ?? null
}

async function findPlayerTab(url: string): Promise<chrome.tabs.Tab | null> {
  const origin = originOf(url)
  if (!origin) return null

  const tabs = await chrome.tabs.query({ url: `${origin}/*` })
  return tabs[0] ?? null
}

/** Escalation ladder. Each step only runs when the one before it failed
 * to produce a fresh heartbeat, and the whole thing resets the moment
 * one arrives. */
async function checkHealth(): Promise<void> {
  const config = await readConfig()
  const url = await playerUrl()
  if (!config.watchdog || !url) return

  // Nothing has ever reported in: either the player isn't running or it
  // predates the bridge. Opening it is the right move only if we are
  // supposed to keep it open.
  if (state.lastBeat === 0) {
    if (config.keepOpen) await openPlayer(url)
    return
  }

  const gap = Date.now() - state.lastBeat
  if (gap < STALE_MS) {
    state.step = 0
    return
  }

  state.step = Math.min(state.step + 1, 3) as State['step']

  if (state.step === 1 && state.tabId !== null) {
    await recordRecovery({ at: Date.now(), action: 'reload', gapMs: gap })
    await chrome.tabs.reload(state.tabId)
    return
  }

  if (state.step === 2) {
    await recordRecovery({ at: Date.now(), action: 'recreate', gapMs: gap })
    if (state.windowId !== null) {
      await chrome.windows.remove(state.windowId).catch(() => {})
    }
    state.windowId = null
    state.tabId = null
    await openPlayer(url)
    return
  }

  await recordRecovery({ at: Date.now(), action: 'restart', gapMs: gap })
  // Managed kiosk sessions only; a no-op elsewhere, which is why it is
  // the last rung rather than the first.
  chrome.runtime.restart?.()
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId !== state.tabId) return
  state.tabId = null

  void (async () => {
    const config = await readConfig()
    const url = await playerUrl()
    if (config.keepOpen && url) await openPlayer(url)
  })()
})

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  const url = changeInfo.url
  if (tabId !== state.tabId || !url) return

  void (async () => {
    const config = await readConfig()
    const player = await playerUrl()
    const origin = originOf(player)
    if (!config.keepOpen || !origin) return
    if (url.startsWith(origin)) return

    // The tab wandered off the player, by a link in a web asset or a
    // stray keystroke. Put it back.
    await chrome.tabs.update(tabId, { url: player })
  })()
})

export { DEFAULT_CONFIG }
