// Routes.
//
// Real paths, not a hash. A static host has no rewrite rules, so a deep
// link is a file that does not exist: the build answers that with a
// 404.html carrying the same app, and the service worker serves the
// shell for any navigation once it is installed.

import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import { BASE } from '../platform/paths.ts'
import { Layout } from './components/Layout.tsx'
import { PinGate } from './PinGate.tsx'
import { PlayerScreen } from './PlayerScreen.tsx'
import { Home } from './pages/Home.tsx'
import { Settings } from './pages/Settings.tsx'
import { SystemInfo } from './pages/SystemInfo.tsx'
import { AppProvider } from './state.tsx'
import { ToastProvider } from './toasts.tsx'

export function App() {
  return (
    <BrowserRouter basename={BASE}>
      <AppProvider>
        <ToastProvider>
          <Routes>
            <Route path="/" element={<PlayerScreen />} />
            <Route
              path="/manage"
              element={
                <PinGate>
                  <Layout />
                </PinGate>
              }
            >
              <Route index element={<Home />} />
              <Route path="settings" element={<Settings />} />
              <Route path="system" element={<SystemInfo />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ToastProvider>
      </AppProvider>
    </BrowserRouter>
  )
}
