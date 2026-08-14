// The page's half of the extension bridge.
//
// Deliberately ignorant of the extension: the page posts window
// messages and listens for an announcement. No extension id, no
// chrome.* API, no build-time coupling, so one build runs with the
// extension, without it, or with a self-hosted copy of it.

const MARKER = 'anthias-web'

type Outgoing =
  | { source: typeof MARKER; type: 'hello' }
  | {
      source: typeof MARKER
      type: 'heartbeat'
      assetId: string | null
      ticks: number
    }

let present = false
let listening = false

/** Whether a bridge has announced itself. False until the extension's
 * content script speaks, which it does at document_start, so this is
 * reliable within a second of load rather than instantly. */
export function extensionPresent(): boolean {
  return present
}

export function listenForExtension(onChange?: (present: boolean) => void): void {
  if (listening) return
  listening = true

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window) return
    const data = event.data as { source?: string; type?: string } | null
    if (data?.source !== MARKER || data.type !== 'extension-present') return

    if (!present) {
      present = true
      onChange?.(true)
    }
  })

  post({ source: MARKER, type: 'hello' })
}

export function sendHeartbeat(assetId: string | null, ticks: number): void {
  post({ source: MARKER, type: 'heartbeat', assetId, ticks })
}

function post(message: Outgoing): void {
  // Targeted at this origin: the message carries nothing sensitive, but
  // a wildcard would also reach every framed web asset.
  window.postMessage(message, window.location.origin)
}
