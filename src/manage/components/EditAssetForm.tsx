// The edit dialog. An installed signage app reopens its configuration
// form; everything else gets the schedule and web-page options.

import { useEffect, useMemo, useState } from 'react'

import type { Asset } from '../../data/types.ts'
import { REFRESH_INTERVAL_S_MAX } from '../../data/types.ts'
import { fetchManifest } from '../../apps/catalog.ts'
import type { AppManifest, SettingValues } from '../../apps/types.ts'
import { getPlayDays } from '../../player/activeWindow.ts'
import { rendererKind } from '../../player/renderers/index.ts'
import { AppConfig } from '../apps/AppsTab.tsx'
import {
  DAY_NAMES,
  fromLocalInputValue,
  toLocalInputValue,
} from '../format.ts'
import { useLibrary } from '../state.tsx'
import { useAction } from '../toasts.tsx'
import { Modal } from './Modal.tsx'

export function EditAsset({
  asset,
  onClose,
}: {
  asset: Asset
  onClose: () => void
}) {
  // An installed signage app reopens the form it was configured with,
  // seeded from the values stamped on the asset. That is the whole
  // reason the values are stored alongside the launch URL.
  if (asset.metadata.app) {
    return <EditApp asset={asset} onClose={onClose} />
  }

  return <EditPlainAsset asset={asset} onClose={onClose} />
}

function EditApp({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const app = asset.metadata.app!
  const [manifest, setManifest] = useState<AppManifest | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    if (!app.manifest_url) {
      setFailure('This app has no manifest recorded.')
      return
    }

    const controller = new AbortController()
    void (async () => {
      try {
        setManifest(await fetchManifest(app.manifest_url, controller.signal))
      } catch (err) {
        if (controller.signal.aborted) return
        setFailure(err instanceof Error ? err.message : String(err))
      }
    })()

    return () => controller.abort()
  }, [app.manifest_url])

  return (
    <Modal title="Edit app" onClose={onClose}>
      <div className="modal-card__body">
        {failure ? (
          <>
            <p style={{ color: '#c0392b', marginTop: 0 }}>{failure}</p>
            <p style={{ opacity: 0.7, fontSize: '0.85rem' }}>
              The app keeps playing from its saved URL. Reconfiguring it
              needs its manifest, which this browser could not fetch.
            </p>
          </>
        ) : manifest ? (
          <AppConfig
            manifest={manifest}
            manifestUrl={app.manifest_url}
            assetId={asset.asset_id}
            initialValues={app.values as SettingValues}
            initialName={asset.name ?? ''}
            onClose={onClose}
          />
        ) : (
          <p style={{ opacity: 0.7, margin: 0 }}>Loading configuration…</p>
        )}
      </div>
    </Modal>
  )
}

function EditPlainAsset({
  asset,
  onClose,
}: {
  asset: Asset
  onClose: () => void
}) {
  const library = useLibrary()
  const run = useAction()

  const [name, setName] = useState(asset.name ?? '')
  const [start, setStart] = useState(toLocalInputValue(asset.start_date))
  const [end, setEnd] = useState(toLocalInputValue(asset.end_date))
  const [duration, setDuration] = useState(String(asset.duration ?? ''))
  const [days, setDays] = useState<number[]>(() => getPlayDays(asset))
  const [from, setFrom] = useState(asset.play_time_from?.slice(0, 5) ?? '')
  const [to, setTo] = useState(asset.play_time_to?.slice(0, 5) ?? '')
  const [nocache, setNocache] = useState(asset.nocache)
  const [skipCheck, setSkipCheck] = useState(asset.skip_asset_check)
  const [refresh, setRefresh] = useState(
    String(asset.metadata.refresh_interval_s ?? ''),
  )
  const [advanced, setAdvanced] = useState(false)
  const [busy, setBusy] = useState(false)

  const isWeb = useMemo(() => rendererKind(asset) === 'web', [asset])

  const save = async () => {
    setBusy(true)
    const parsedDuration = duration.trim() ? Number(duration) : null

    const ok = await run(
      () =>
        library.update(asset.asset_id, {
          name: name.trim() || null,
          start_date: fromLocalInputValue(start),
          end_date: fromLocalInputValue(end),
          duration: parsedDuration,
          play_days: days.length ? [...days].sort((a, b) => a - b) : [1, 2, 3, 4, 5, 6, 7],
          play_time_from: from ? `${from}:00` : null,
          play_time_to: to ? `${to}:00` : null,
          nocache,
          skip_asset_check: skipCheck,
          metadata: refresh.trim()
            ? { ...asset.metadata, refresh_interval_s: Number(refresh) }
            : withoutRefresh(asset.metadata),
        }),
      'Asset saved',
    )
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <Modal
      title="Edit asset"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="app-btn app-btn-link"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className="app-btn app-btn-primary"
            onClick={() => void save()}
            disabled={busy}
          >
            <i className="ti ti-check" />
            <span>Save</span>
          </button>
        </>
      }
    >
      <div className="modal-card__body">
        <div className="app-floating mb-3">
          <input
            type="text"
            className="app-input"
            id="edit-name"
            placeholder=" "
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <label htmlFor="edit-name">Name</label>
        </div>

        <div className="app-floating mb-3">
          <input
            type="text"
            className="app-input"
            id="edit-uri"
            value={asset.uri ?? ''}
            readOnly
          />
          <label htmlFor="edit-uri">Asset location</label>
        </div>

        <div className="app-form-grid mb-3">
          <div className="app-floating">
            <input
              type="datetime-local"
              className="app-input"
              id="edit-start"
              value={start}
              onChange={(event) => setStart(event.target.value)}
            />
            <label htmlFor="edit-start">Start</label>
          </div>
          <div className="app-floating">
            <input
              type="datetime-local"
              className="app-input"
              id="edit-end"
              value={end}
              onChange={(event) => setEnd(event.target.value)}
            />
            <label htmlFor="edit-end">End</label>
          </div>
        </div>

        <div className="app-floating mb-3">
          <input
            type="number"
            className="app-input"
            id="edit-duration"
            min={1}
            placeholder=" "
            value={duration}
            onChange={(event) => setDuration(event.target.value)}
          />
          <label htmlFor="edit-duration">Duration (seconds)</label>
        </div>

        <button
          type="button"
          className="modal-section__toggle"
          onClick={() => setAdvanced((value) => !value)}
        >
          <i className={`ti ti-chevron-${advanced ? 'down' : 'right'}`} />
          <span>Schedule and options</span>
        </button>

        {advanced && (
          <div style={{ marginTop: '1rem' }}>
            <p className="stat-card__label" style={{ marginBottom: '0.5rem' }}>
              Play days
            </p>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '0.5rem',
                marginBottom: '1rem',
              }}
            >
              {DAY_NAMES.map((label, index) => {
                const day = index + 1
                const checked = days.includes(day)
                return (
                  <label
                    key={label}
                    className={`schedule-chip${checked ? ' schedule-chip--day' : ''}`}
                    style={{ cursor: 'pointer' }}
                  >
                    <input
                      type="checkbox"
                      className="app-check-input"
                      checked={checked}
                      onChange={() =>
                        setDays((current) =>
                          checked
                            ? current.filter((value) => value !== day)
                            : [...current, day],
                        )
                      }
                    />
                    <span>{label}</span>
                  </label>
                )
              })}
            </div>

            <div className="app-form-grid mb-3">
              <div className="app-floating">
                <input
                  type="time"
                  className="app-input"
                  id="edit-play-from"
                  value={from}
                  onChange={(event) => setFrom(event.target.value)}
                />
                <label htmlFor="edit-play-from">Play from</label>
              </div>
              <div className="app-floating">
                <input
                  type="time"
                  className="app-input"
                  id="edit-play-to"
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                />
                <label htmlFor="edit-play-to">Play until</label>
              </div>
            </div>

            <div className="app-check mb-2">
              <input
                type="checkbox"
                className="app-check-input"
                id="edit-nocache"
                checked={nocache}
                onChange={(event) => setNocache(event.target.checked)}
              />
              <label className="app-check-label ml-2" htmlFor="edit-nocache">
                No cache
              </label>
            </div>

            <div className="app-check mb-3">
              <input
                type="checkbox"
                className="app-check-input"
                id="edit-skip"
                checked={skipCheck}
                onChange={(event) => setSkipCheck(event.target.checked)}
              />
              <label className="app-check-label ml-2" htmlFor="edit-skip">
                Skip asset check
              </label>
            </div>

            {isWeb && (
              <div className="app-floating">
                <input
                  type="number"
                  className="app-input"
                  id="edit-refresh-interval"
                  min={0}
                  max={REFRESH_INTERVAL_S_MAX}
                  placeholder=" "
                  value={refresh}
                  onChange={(event) => setRefresh(event.target.value)}
                />
                <label htmlFor="edit-refresh-interval">
                  Auto-refresh interval (seconds)
                </label>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}

function withoutRefresh(metadata: Asset['metadata']): Asset['metadata'] {
  const copy = { ...metadata }
  delete copy.refresh_interval_s
  return copy
}
