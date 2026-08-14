// Shown when the playlist has nothing active. A browser cannot report
// the device's IP, so this is the logo plus a status line.

import { appUrl } from '../platform/paths.ts'

/** How to reach the management UI, in the two ways PlayerScreen offers.
 * Shown only on the splash: an empty screen is exactly when somebody
 * needs to get in, and a hint over playing content would burn in. */
const WAY_IN =
  'Press Esc or Ctrl+M to manage this screen · on a touchscreen, tap the top-right corner five times'

export function createSplash(message: string, playerName: string): HTMLElement {
  const container = document.createElement('div')
  container.style.position = 'relative'
  container.style.width = '100%'
  container.style.height = '100%'
  container.style.display = 'flex'
  container.style.flexDirection = 'column'
  container.style.alignItems = 'center'
  container.style.justifyContent = 'center'
  container.style.gap = '1.5rem'
  container.style.backgroundColor = 'var(--color-bg, #1f0029)'
  container.style.color = 'var(--color-text-on-dark, #fff)'
  container.style.fontFamily = '"Plus Jakarta Sans", Helvetica, Arial, sans-serif'

  const logo = document.createElement('img')
  logo.src = appUrl('icons/logo-full-splash.svg')
  logo.alt = 'Anthias'
  logo.style.width = 'min(40vw, 480px)'
  logo.style.maxHeight = '40vh'

  const status = document.createElement('p')
  status.textContent = message
  status.style.margin = '0'
  status.style.fontSize = 'clamp(1rem, 2.2vw, 1.75rem)'
  status.style.opacity = '0.85'

  container.append(logo, status)

  if (playerName) {
    const name = document.createElement('p')
    name.textContent = playerName
    name.style.margin = '0'
    name.style.fontSize = 'clamp(0.85rem, 1.4vw, 1.1rem)'
    name.style.opacity = '0.55'
    container.append(name)
  }

  const hint = document.createElement('p')
  hint.textContent = WAY_IN
  hint.style.position = 'absolute'
  hint.style.bottom = 'clamp(1rem, 4vh, 3rem)'
  hint.style.left = '50%'
  hint.style.transform = 'translateX(-50%)'
  hint.style.margin = '0'
  hint.style.maxWidth = '90vw'
  hint.style.textAlign = 'center'
  hint.style.fontSize = 'clamp(0.7rem, 1.1vw, 0.95rem)'
  hint.style.opacity = '0.45'
  container.append(hint)

  return container
}
