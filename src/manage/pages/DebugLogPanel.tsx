// The debug log panel on System info.
//
// Reads the ring buffer live and offers the file behind it, which is
// what an operator sends on when a screen misbehaves.

import { useSyncExternalStore } from 'react'

import { MAX_FILE_BYTES } from '../../data/logFile.ts'
import { clearLog, getLogEntries, subscribeLog } from '../../lib/log.ts'
import { debugLogFile } from '../state.tsx'

const MAX_FILE_MB = Math.round(MAX_FILE_BYTES / (1024 * 1024))

/** Verbose player output, when the setting is on. */
export function DebugLogPanel({ enabled }: { enabled: boolean }) {
  const entries = useSyncExternalStore(subscribeLog, getLogEntries)

  if (!enabled) return null

  const download = async () => {
    const file = debugLogFile()
    // Writes are debounced, so without this the last couple of seconds
    // are missing from the download, which is usually the interesting
    // part.
    await file.flush()
    const text = (await file.read()) || 'No entries.'
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `anthias-web-${new Date().toISOString().slice(0, 10)}.log`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  return (
    <section className="settings-section">
      <div className="settings-section__header">
        <div>
          <h2>Debug log</h2>
          <p className="settings-section__lede">
            What the player is doing, newest first, showing the last 100.
            The full history goes to <code>debug.log</code> in this
            device&apos;s storage, so it survives a reload or a crash and
            Download gives you far more than this table does. The file
            drops its oldest entries once it reaches {MAX_FILE_MB} MB, and
            is deleted when you turn debug logging off.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button
            type="button"
            className="app-btn app-btn-light app-btn-pill"
            onClick={() => void download()}
          >
            <i className="ti ti-download" />
            <span>Download</span>
          </button>
          {entries.length > 0 && (
            <button
              type="button"
              className="app-btn app-btn-link"
              onClick={() => clearLog()}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {entries.length === 0 ? (
        <p style={{ margin: 0, opacity: 0.7 }}>
          Nothing yet. The player writes here as it plays.
        </p>
      ) : (
        <table className="asset-table">
          <thead>
            <tr>
              <th scope="col" style={{ width: '18%' }}>
                Time
              </th>
              <th scope="col" style={{ width: '14%' }}>
                Scope
              </th>
              <th scope="col">Message</th>
            </tr>
          </thead>
          <tbody>
            {[...entries]
              .reverse()
              .slice(0, 100)
              .map((entry, index) => (
                <tr key={`${entry.at}-${index}`}>
                  <td data-label="Time">
                    {new Date(entry.at).toLocaleTimeString()}
                  </td>
                  <td data-label="Scope">{entry.scope}</td>
                  <td data-label="Message">{entry.message}</td>
                </tr>
              ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
