// Explicit registration so the scope matches the base path on both
// hosting layouts. On the Pages project site the worker is served from
// /Anthias-Web/sw.js and can only intercept requests under that path,
// which is why media URLs are base-relative.

import { BASE } from './paths.ts'

export type ServiceWorkerState =
  | 'unsupported'
  | 'registering'
  | 'active'
  | 'failed'

/** vite-plugin-pwa serves the worker from a different path in dev than
 * the one it emits at build time. Registering the built path in dev
 * gets index.html back, the registration fails on MIME type, and the
 * media route silently stops working, which is exactly the thing dev is
 * for exercising. */
const SW_URL = import.meta.env.DEV
  ? `${BASE}dev-sw.js?dev-sw`
  : `${BASE}sw.js`

export async function registerServiceWorker(): Promise<ServiceWorkerState> {
  if (!('serviceWorker' in navigator)) return 'unsupported'

  try {
    const registration = await navigator.serviceWorker.register(SW_URL, {
      scope: BASE,
      type: 'module',
    })
    await navigator.serviceWorker.ready
    return registration.active ? 'active' : 'registering'
  } catch (err) {
    console.error('Service worker registration failed', err)
    return 'failed'
  }
}
