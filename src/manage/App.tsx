// Routes. Hash routing on purpose: a GitHub Pages project site has no
// rewrite rules, so a history-routed deep link would 404.

import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'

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
    <HashRouter>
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
    </HashRouter>
  )
}
