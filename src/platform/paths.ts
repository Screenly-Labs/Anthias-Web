// Every runtime URL goes through here.
//
// On the GitHub Pages project site the app lives under /Anthias-Web/,
// and a service worker can only intercept requests inside its own
// scope. Media URLs therefore have to be base-relative: a hard-coded
// /media/... would sail straight past the fetch handler and 404.

// The `?? '/'` matters outside a Vite build (unit tests, a worker that
// missed the define): without it every media URL becomes
// "undefinedmedia/…" and nothing resolves.
export const BASE = import.meta.env.BASE_URL ?? '/'

/** Path prefix the service worker serves OPFS media from. */
export const MEDIA_PREFIX = `${BASE}media/`

/** OPFS directory the media files actually live in. This is a
 * filesystem path, not a URL, so it is unaffected by the base. */
export const MEDIA_DIR = 'media'

export function mediaUrl(assetId: string, extension: string): string {
  const suffix = extension.replace(/^\./, '')
  return `${MEDIA_PREFIX}${assetId}${suffix ? `.${suffix}` : ''}`
}

export function appUrl(path = ''): string {
  return `${BASE}${path.replace(/^\//, '')}`
}
