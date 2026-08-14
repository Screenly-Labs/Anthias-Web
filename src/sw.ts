/// <reference lib="webworker" />

// Two jobs: keep the app shell available offline, and serve media out of
// OPFS with Range support so <video> can seek.
//
// Hand-rolled rather than workbox: the precache is a flat list of URLs
// and the interesting behaviour (206 responses from an OPFS file) isn't
// something a generic caching strategy covers.

import { OpfsVfs } from './data/vfs.ts'
import { hashRedirectTarget } from './platform/hashRedirect.ts'

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>
}

const VERSION = 'v1'
const SHELL_CACHE = `anthias-shell-${VERSION}`
const MEDIA_PREFIX = new URL('media/', self.registration.scope).pathname
const MEDIA_DIR = 'media'
/** The shell entry every navigation is answered from. A navigation
 * arrives as a request for `${scope}`, which never matches the
 * `${scope}index.html` precache key, so the two are bridged here. */
const INDEX_URL = new URL('index.html', self.registration.scope).href
const BASE = new URL(self.registration.scope).pathname

const vfs = new OpfsVfs()

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE)

      // Fetched with cache: 'reload' so the HTTP cache can't satisfy the
      // precache. GitHub Pages serves index.html with max-age=600, and a
      // stale copy would reference hashed assets that activate() has
      // just evicted.
      await Promise.all(
        self.__WB_MANIFEST.map(async (entry) => {
          const response = await fetch(
            new Request(entry.url, { cache: 'reload' }),
          )
          if (!response.ok) {
            throw new Error(`Precache failed for ${entry.url}`)
          }
          await cache.put(entry.url, response)
        }),
      )

      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys
          .filter((key) => key.startsWith('anthias-shell-') && key !== SHELL_CACHE)
          .map((key) => caches.delete(key)),
      )
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (url.pathname.startsWith(MEDIA_PREFIX)) {
    event.respondWith(serveMedia(url, request))
    return
  }

  if (request.mode === 'navigate') {
    // A path route reaches the shell with no hash, so the router would
    // render the player rather than the page that was asked for. The
    // generated 404.html does the same translation for a device that
    // has not installed this worker yet.
    const target = hashRedirectTarget(url.pathname, url.search, url.hash, BASE)
    if (target) {
      event.respondWith(Promise.resolve(Response.redirect(target, 302)))
      return
    }

    event.respondWith(serveNavigation(request))
    return
  }

  event.respondWith(serveShell(request))
})

/** Navigations are answered from the precached index, so booting the
 * player never depends on the network. A new deploy reaches the device
 * through the service worker update, which repopulates this cache. */
async function serveNavigation(request: Request): Promise<Response> {
  const cache = await caches.open(SHELL_CACHE)
  const shell = await cache.match(INDEX_URL)
  if (shell) return shell

  return await fetch(request)
}

/** Cache-first for everything else in the shell, with a network
 * fallback for anything not precached. */
async function serveShell(request: Request): Promise<Response> {
  const cache = await caches.open(SHELL_CACHE)
  const hit = await cache.match(request, { ignoreSearch: true })
  if (hit) return hit

  return await fetch(request)
}

async function serveMedia(url: URL, request: Request): Promise<Response> {
  const name = url.pathname.slice(MEDIA_PREFIX.length)
  if (!name || name.includes('/')) return new Response(null, { status: 404 })

  const file = await vfs.readFile(`${MEDIA_DIR}/${name}`)
  if (!file) return new Response(null, { status: 404 })

  const type = file.type || guessType(name)
  const range = request.headers.get('Range')
  if (!range) {
    return new Response(file, {
      status: 200,
      headers: {
        'Content-Type': type,
        'Content-Length': String(file.size),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
      },
    })
  }

  const parsed = parseRange(range, file.size)
  if (!parsed) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${file.size}` },
    })
  }

  const { start, end } = parsed
  return new Response(file.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': type,
      'Content-Length': String(end - start + 1),
      'Content-Range': `bytes ${start}-${end}/${file.size}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    },
  })
}

/** Single-range only, which is all <video> and <img> ask for. */
function parseRange(
  header: string,
  size: number,
): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return null

  const [, rawStart = '', rawEnd = ''] = match
  if (rawStart === '' && rawEnd === '') return null

  let start: number
  let end: number
  if (rawStart === '') {
    // Suffix form: the last N bytes.
    const length = Number(rawEnd)
    if (!Number.isFinite(length) || length <= 0) return null
    start = Math.max(0, size - length)
    end = size - 1
  } else {
    start = Number(rawStart)
    end = rawEnd === '' ? size - 1 : Number(rawEnd)
  }

  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  if (start > end || start >= size) return null
  return { start, end: Math.min(end, size - 1) }
}

const TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  m4v: 'video/mp4',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  avif: 'image/avif',
}

function guessType(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  return TYPES[ext] ?? 'application/octet-stream'
}
