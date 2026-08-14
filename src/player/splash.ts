// Shown when the playlist has nothing active. A browser cannot report
// the device's IP, so this is the logo plus a status line.

import { appUrl } from '../platform/paths.ts'

export function createSplash(message: string, playerName: string): HTMLElement {
  const container = document.createElement('div')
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

  return container
}
