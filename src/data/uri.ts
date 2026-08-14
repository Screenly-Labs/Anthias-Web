// Asset URI handling.
//
// A schemeless URI is the trap here. "google.com" in an iframe src is
// not a host, it is a *relative path*, so the browser resolves it
// against the player and loads the player inside itself. The result
// looks like the app is previewing the wrong thing rather than like a
// broken address, which is exactly the kind of bug that wastes an
// afternoon.

import { MEDIA_DIR } from '../platform/paths.ts'

/** Adds a scheme when the operator didn't type one, which is most of
 * the time. Anything that already has a scheme is left alone, including
 * schemes we don't support, so validation can report them properly. */
export function normaliseAssetUri(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) return ''

  // Local media, or a root-relative path the service worker serves.
  if (trimmed.startsWith('/')) return trimmed
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed

  return `https://${trimmed}`
}

export type UriProblem =
  | { ok: true }
  | { ok: false; reason: string }

/** Checks a URI is something the player can actually load. */
export function checkAssetUri(uri: string): UriProblem {
  if (!uri) return { ok: false, reason: 'Enter a URL.' }
  if (uri.startsWith('/')) return { ok: true }

  let parsed: URL
  try {
    parsed = new URL(uri)
  } catch {
    return { ok: false, reason: 'That is not a valid URL.' }
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      reason: `${parsed.protocol.replace(':', '')} addresses can't be played in a browser.`,
    }
  }

  if (isSelfReference(uri)) {
    return {
      ok: false,
      reason: 'That address points back at this player.',
    }
  }

  return { ok: true }
}

/** True when a URI resolves to the player itself, which would embed the
 * app inside its own iframe. Media served by our own service worker is
 * the one legitimate case. */
export function isSelfReference(uri: string): boolean {
  if (typeof window === 'undefined') return false

  let resolved: URL
  try {
    resolved = new URL(uri, window.location.href)
  } catch {
    return false
  }

  if (resolved.origin !== window.location.origin) return false
  return !resolved.pathname.includes(`/${MEDIA_DIR}/`)
}
