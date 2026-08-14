// Where the app catalogue comes from, and what counts as an app.
//
// Where the app store lives, and which hosts an app may come from. There
// is no server here, so the env var becomes a build-time Vite variable
// and the host check runs where the asset is written.

export const APP_STORE_INDEX_URL =
  import.meta.env.VITE_APP_STORE_INDEX_URL ??
  'https://signage-apps.com/manifest.json'

/** Host suffixes an app's launch URL and manifest may live on.
 *
 * The catalogue is fetched in the browser, so nothing downstream can
 * re-derive an app's real origin from the store. Without this check,
 * installing an "app" would be a way to stamp the app badge, and its
 * edit-time config form, onto an arbitrary URL. It guards data
 * integrity rather than access: any URL can already be added from the
 * URL tab. */
export const APP_STORE_ALLOWED_HOST_SUFFIXES = (
  import.meta.env.VITE_APP_STORE_HOST_SUFFIXES ?? '.srly.io,.signage-apps.com'
)
  .split(',')
  .map((suffix: string) => suffix.trim())
  .filter(Boolean)

/** Matched on a dotted boundary, so `.srly.io` covers `weather.srly.io`
 * and `srly.io` itself, but never `evilsrly.io`. */
export function isAllowedAppHost(
  host: string,
  suffixes: string[] = APP_STORE_ALLOWED_HOST_SUFFIXES,
): boolean {
  const hostname = (host || '').toLowerCase()
  if (!hostname) return false

  return suffixes.some((suffix) => {
    const bare = suffix.trim().replace(/^\./, '').toLowerCase()
    if (!bare) return false
    return hostname === bare || hostname.endsWith(`.${bare}`)
  })
}

export function isAllowedAppUrl(url: string): boolean {
  try {
    return isAllowedAppHost(new URL(url).hostname)
  } catch {
    return false
  }
}
