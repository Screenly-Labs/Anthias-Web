import './instrument.ts'
import * as Sentry from '@sentry/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '@fontsource/plus-jakarta-sans/400.css'
import '@fontsource/plus-jakarta-sans/700.css'
import '@tabler/icons-webfont/dist/tabler-icons.css'
import './styles/tailwind.css'
import './styles/index.scss'
import './styles/app.scss'

import { App } from './manage/App.tsx'
import { registerServiceWorker } from './platform/serviceWorker.ts'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root')

createRoot(root, {
  onUncaughtError: Sentry.reactErrorHandler(),
  onCaughtError: Sentry.reactErrorHandler(),
  onRecoverableError: Sentry.reactErrorHandler(),
}).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Registered after the first paint: the player should start even if the
// worker is slow to install, and media served from OPFS only needs it
// once an asset is actually shown.
void registerServiceWorker()
