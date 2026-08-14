// The PIN asked for before the management UI opens.
//
// Deliberately not a login: there is no server, no account and no
// secret worth protecting cryptographically. It stops someone walking
// past a screen from reordering the playlist, and it is stored in the
// document in the clear, which the Settings copy says plainly.

import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'

import { useSettings } from './state.tsx'

const SESSION_KEY = 'anthias-web.manage-unlocked'

export function PinGate({ children }: { children: ReactNode }) {
  const settings = useSettings()
  const navigate = useNavigate()
  const [unlocked, setUnlocked] = useState(
    () => sessionStorage.getItem(SESSION_KEY) === 'true',
  )
  const [entry, setEntry] = useState('')
  const [wrong, setWrong] = useState(false)

  if (!settings.manage_pin || unlocked) return <>{children}</>

  const submit = () => {
    if (entry === settings.manage_pin) {
      sessionStorage.setItem(SESSION_KEY, 'true')
      setUnlocked(true)
      return
    }
    setWrong(true)
    setEntry('')
  }

  return (
    <div
      className="app-container"
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <form
        className="surface"
        style={{ padding: '2rem', width: 'min(420px, 100%)' }}
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <h1 className="page-header" style={{ marginBottom: '0.5rem' }}>
          Enter PIN
        </h1>
        <p style={{ opacity: 0.7, marginTop: 0 }}>
          This screen is locked. Enter the management PIN to continue.
        </p>

        <div className="app-floating" style={{ margin: '1rem 0' }}>
          <input
            type="password"
            inputMode="numeric"
            className="app-input"
            id="pin"
            placeholder=" "
            autoFocus
            value={entry}
            onChange={(event) => {
              setEntry(event.target.value)
              setWrong(false)
            }}
          />
          <label htmlFor="pin">PIN</label>
        </div>

        {wrong && (
          <p style={{ color: '#c0392b', marginTop: 0 }}>That PIN is wrong.</p>
        )}

        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="app-btn app-btn-link"
            onClick={() => navigate('/')}
          >
            Back to playback
          </button>
          <button type="submit" className="app-btn app-btn-primary">
            Unlock
          </button>
        </div>
      </form>
    </div>
  )
}
