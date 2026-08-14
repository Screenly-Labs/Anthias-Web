// What a browser can see about the device it runs on:
// load average, uptime and device model don't exist in a tab, so this
// reports the storage estimate, the persistence grant (which decides
// whether the device keeps its playlist), the screen, the browser build
// and the playback error log.

import { useCallback, useEffect, useState } from 'react'

import { probeAutoplay, type AutoplayState } from '../../platform/autoplay.ts'
import { extensionPresent, listenForExtension } from '../../platform/extension.ts'
import { BASE } from '../../platform/paths.ts'
import {
  formatBytes,
  getStorageInfo,
  requestPersistence,
  type StorageInfo,
} from '../../platform/storage.ts'
import { useApp, useDocument, useLibrary } from '../state.tsx'
import { DebugLogPanel } from './DebugLogPanel.tsx'
import { usePageTitle } from '../useTitle.ts'
import { useAction } from '../toasts.tsx'
import { formatAssetDate } from '../format.ts'

type DeviceMemoryNavigator = Navigator & { deviceMemory?: number }
type MemoryPerformance = Performance & {
  memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number }
}

const SOURCE_LABELS: Record<string, { value: string; meta: string }> = {
  primary: { value: 'Normal', meta: 'Loaded from db.json' },
  tmp: {
    value: 'Recovered',
    meta: 'A write was interrupted; the newer document was promoted',
  },
  backup: {
    value: 'Recovered from backup',
    meta: 'db.json was unreadable; the previous document was restored',
  },
  fresh: {
    value: 'Started empty',
    meta: 'No readable document was found at boot',
  },
}

export function SystemInfo() {
  const doc = useDocument()
  const library = useLibrary()
  const { store } = useApp()
  const run = useAction()

  const [storage, setStorage] = useState<StorageInfo | null>(null)
  const [worker, setWorker] = useState('checking')
  const [autoplay, setAutoplay] = useState<AutoplayState>('unknown')

  usePageTitle('System Info')

  const refresh = useCallback(async () => {
    setStorage(await getStorageInfo())
    const registration = await navigator.serviceWorker?.getRegistration(BASE)
    setWorker(registration?.active ? 'active' : 'not registered')
    setAutoplay(await probeAutoplay())
  }, [])

  const [extension, setExtension] = useState(extensionPresent())

  useEffect(() => {
    void refresh()
    listenForExtension(setExtension)
    // The announcement may already have happened before this page
    // mounted, so take the current answer too.
    setExtension(extensionPresent())
  }, [refresh])

  const memory = (navigator as DeviceMemoryNavigator).deviceMemory
  const heap = (performance as MemoryPerformance).memory

  return (
    <div className="app-container">
      <div className="page-header-bar">
        <div className="page-header-bar__title">
          <h1 className="page-header">System Info</h1>
          <p className="page-header-bar__lede">
            What this device reports about itself.
          </p>
        </div>
        <div className="page-header-bar__actions">
          <button
            type="button"
            className="app-btn app-btn-light app-btn-pill"
            onClick={() => void refresh()}
          >
            <i className="ti ti-refresh" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="settings-stack">
      <section className="settings-section">
        <div className="settings-section__header">
          <div>
            <h2>Storage</h2>
            <p className="settings-section__lede">
              Media and the playlist live in origin-private storage. Without
              the persistence grant the browser may evict them when the
              device runs low on disk.
            </p>
          </div>
        </div>

        <div className="stat-grid">
          <Stat
            label="Used"
            value={formatBytes(storage?.usage ?? null)}
            meta={`of ${formatBytes(storage?.quota ?? null)}`}
          />
          <Stat
            label="Persisted"
            value={storage?.persisted ? 'Yes' : 'No'}
            meta={storage?.persisted ? 'Exempt from eviction' : 'Evictable'}
          />
          <Stat label="Assets" value={String(doc.assets.length)} />
          <Stat
            label="Document"
            value={SOURCE_LABELS[store.source]?.value ?? store.source}
            meta={
              SOURCE_LABELS[store.source]?.meta ?? `revision ${doc.revision}`
            }
          />
        </div>

        {!storage?.persisted && (
          <div style={{ marginTop: '1rem' }}>
            <button
              type="button"
              className="app-btn app-btn-primary"
              onClick={() =>
                void run(async () => {
                  const granted = await requestPersistence()
                  await refresh()
                  if (!granted) throw new Error('The browser refused')
                }, 'Storage is now persistent')
              }
            >
              <i className="ti ti-lock" />
              <span>Request persistent storage</span>
            </button>
          </div>
        )}
      </section>

      <section className="settings-section">
        <div className="settings-section__header">
          <div>
            <h2>Device</h2>
          </div>
        </div>

        <div className="stat-grid">
          <Stat
            label="Screen"
            value={`${window.screen.width} × ${window.screen.height}`}
            meta={`${window.devicePixelRatio}× density`}
          />
          <Stat
            label="Memory"
            value={memory ? `${memory} GB` : 'unknown'}
            meta={
              heap
                ? `heap ${formatBytes(heap.usedJSHeapSize)} of ${formatBytes(
                    heap.jsHeapSizeLimit,
                  )}`
                : undefined
            }
          />
          <Stat label="Service worker" value={worker} meta={BASE} />
          <Stat
            label="Browser"
            value={browserVersion()}
            meta={navigator.language}
          />
          <Stat
            label="Sound"
            value={
              autoplay === 'allowed'
                ? 'Autoplay allowed'
                : autoplay === 'muted-only'
                  ? 'Muted only'
                  : 'checking'
            }
            meta={
              autoplay === 'muted-only'
                ? 'Video plays silently until a policy or launch flag allows autoplay with sound'
                : undefined
            }
          />
          <Stat
            label="Kiosk extension"
            value={extension ? 'Connected' : 'Not detected'}
            meta={
              extension
                ? 'Web assets unblocked, out-of-process watchdog active'
                : 'Web assets may render blank; recovery is limited to this page'
            }
          />
          <Stat
            label="Wake lock"
            value={'wakeLock' in navigator ? 'Supported' : 'Unavailable'}
            meta={
              'wakeLock' in navigator
                ? 'Held while the player is on screen'
                : 'The screen may sleep; use an OS power policy'
            }
          />
        </div>
      </section>

      <DebugLogPanel enabled={doc.settings.debug_logging} />

      <section className="settings-section">
        <div className="settings-section__header">
          <div>
            <h2>Playback errors</h2>
            <p className="settings-section__lede">
              The most recent failures the player recorded.
            </p>
          </div>
          {doc.errors.length > 0 && (
            <button
              type="button"
              className="app-btn app-btn-link"
              onClick={() => void run(() => library.clearErrors())}
            >
              Clear
            </button>
          )}
        </div>

        {doc.errors.length === 0 ? (
          <p style={{ margin: 0, opacity: 0.7 }}>Nothing recorded.</p>
        ) : (
          <table className="asset-table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Kind</th>
                <th scope="col">Message</th>
              </tr>
            </thead>
            <tbody>
              {[...doc.errors]
                .reverse()
                .slice(0, 50)
                .map((error) => (
                  <tr key={`${error.at}-${error.message}`}>
                    <td data-label="When">
                      {formatAssetDate(
                        new Date(error.at).toISOString(),
                        doc.settings.date_format,
                        doc.settings.use_24_hour_clock,
                      )}
                    </td>
                    <td data-label="Kind">{error.kind}</td>
                    <td data-label="Message">{error.message}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </section>
      </div>
    </div>
  )
}

function Stat({
  label,
  value,
  meta,
}: {
  label: string
  value: string
  meta?: string
}) {
  return (
    <div className="stat-card">
      <p className="stat-card__label">{label}</p>
      <div className="stat-card__value">{value}</div>
      {meta && <div className="stat-card__meta">{meta}</div>}
    </div>
  )
}

function browserVersion(): string {
  const match = /(Chrome|Edg|Firefox|Version)\/(\d+)/.exec(navigator.userAgent)
  if (!match) return 'unknown'
  const name = match[1] === 'Edg' ? 'Edge' : match[1]
  return `${name} ${match[2]}`
}
