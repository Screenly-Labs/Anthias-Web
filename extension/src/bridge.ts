// Content script: relays the player's heartbeat to the background
// worker, and is how the extension discovers where the player lives.
//
// It is declared for all http(s) pages, because the alternative is
// making the operator type a URL before anything works. It stays inert
// everywhere else: nothing is sent, nothing is announced, and no port
// is opened until a page posts the player's marker message to itself.
//
// Going through a content script rather than externally_connectable
// also means the page never needs to know an extension id, so the same
// build of the player works with or without the extension, and with a
// self-hosted copy of it.

import { HEARTBEAT_PORT, PAGE_MESSAGE } from './shared.ts'

type PageMessage = {
  source: typeof PAGE_MESSAGE
  type: 'heartbeat' | 'hello'
  assetId?: string | null
  ticks?: number
}

let port: chrome.runtime.Port | null = null

function connect(): chrome.runtime.Port | null {
  if (port) return port
  try {
    port = chrome.runtime.connect({ name: HEARTBEAT_PORT })
    port.onDisconnect.addListener(() => {
      port = null
    })
    return port
  } catch {
    // The extension was reloaded or removed underneath us. The page
    // carries on; it just loses out-of-process supervision.
    return null
  }
}

window.addEventListener('message', (event: MessageEvent<PageMessage>) => {
  // Only the page itself, never an embedded web asset: a signage page
  // renders arbitrary third-party sites in iframes, and one of those
  // must not be able to drive the extension.
  if (event.source !== window) return

  const message = event.data
  if (!message || message.source !== PAGE_MESSAGE) return

  connect()?.postMessage({
    type: message.type,
    assetId: message.assetId ?? null,
    ticks: message.ticks ?? 0,
  })

  // Announced only in reply to the handshake, never unprompted and not
  // on every heartbeat: on a page that isn't the player this script
  // must leave no trace, and on the player it must not post a message
  // into the page every few seconds for the life of the device.
  if (message.type === 'hello') {
    window.postMessage(
      { source: PAGE_MESSAGE, type: 'extension-present' },
      window.location.origin,
    )
  }
})
