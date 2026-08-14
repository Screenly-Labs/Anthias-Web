// The Add → Apps tab: the signage app store, fetched in the browser.
//
// The index and every manifest send Access-Control-Allow-Origin: *, so
// the catalogue loads from the operator's browser and the device never
// has to reach the store. That is the only arrangement available to a
// player with no server of its own.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { loadCatalog } from '../../apps/catalog.ts'
import { buildLaunchUrl } from '../../apps/launch-url.ts'
import { APP_STORE_INDEX_URL } from '../../apps/store.ts'
import { suggestedName } from '../../apps/suggested-name.ts'
import type {
  AppManifest,
  CatalogApp,
  SettingValue,
  SettingValues,
} from '../../apps/types.ts'
import { useLibrary } from '../state.tsx'
import { useAction } from '../toasts.tsx'
import { defaultsOf, ManifestForm } from './ManifestForm.tsx'

/** How long to wait for the store index and its manifests. */
const CATALOG_TIMEOUT_MS = 15_000

export function AppsTab({ onClose }: { onClose: () => void }) {
  const timedOut = useRef(false)
  const [apps, setApps] = useState<CatalogApp[]>([])
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<CatalogApp | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    // A store that accepts the connection and then never answers would
    // otherwise leave the operator watching a spinner with no way to
    // tell it apart from a slow one.
    const timer = setTimeout(() => {
      timedOut.current = true
      controller.abort()
    }, CATALOG_TIMEOUT_MS)

    void (async () => {
      try {
        setApps(await loadCatalog(APP_STORE_INDEX_URL, controller.signal))
        setPhase('ready')
      } catch (err) {
        if (timedOut.current) {
          setPhase('error')
          setError('The app store did not respond.')
          return
        }
        if (controller.signal.aborted) return
        setPhase('error')
        setError(
          err instanceof Error ? err.message : 'Could not reach the app store',
        )
      } finally {
        clearTimeout(timer)
      }
    })()

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [])

  if (selected) {
    return (
      <AppConfig
        manifest={selected.manifest}
        manifestUrl={selected.manifestUrl}
        onBack={() => setSelected(null)}
        onClose={onClose}
      />
    )
  }

  if (phase === 'loading') {
    return <p style={{ opacity: 0.7 }}>Loading apps…</p>
  }

  if (phase === 'error') {
    return (
      <div>
        <p style={{ color: '#c0392b', marginTop: 0 }}>{error}</p>
        <p style={{ opacity: 0.7, fontSize: '0.85rem' }}>
          The catalogue is fetched by this browser, not by the player, so a
          device with no internet can still play everything already
          installed.
        </p>
      </div>
    )
  }

  return (
    <div style={{ display: 'grid', gap: '0.5rem' }}>
      {apps.map((app) => (
        <button
          key={app.id}
          type="button"
          onClick={() => setSelected(app)}
          style={{
            display: 'flex',
            gap: '0.75rem',
            alignItems: 'center',
            textAlign: 'left',
            padding: '0.6rem 0.5rem',
            background: 'transparent',
            border: 0,
            borderTop: '1px solid rgba(128,128,128,0.2)',
            cursor: 'pointer',
            font: 'inherit',
            color: 'inherit',
          }}
        >
          {app.manifest.icon ? (
            <img
              src={new URL(app.manifest.icon, app.manifestUrl).href}
              alt=""
              width={32}
              height={32}
              style={{ borderRadius: '0.4rem', flex: 'none' }}
            />
          ) : (
            <span className="asset-cell-name__icon">
              <i className="ti ti-apps" />
            </span>
          )}
          <span style={{ minWidth: 0 }}>
            <strong>{app.manifest.name}</strong>
            <span
              style={{
                display: 'block',
                opacity: 0.7,
                fontSize: '0.8rem',
              }}
            >
              {app.manifest.summary ?? app.manifest.description}
            </span>
          </span>
        </button>
      ))}
    </div>
  )
}

/** Config form for one app: settings on the left of the operator's
 * attention, the derived name and the resulting URL below it. */
export function AppConfig({
  manifest,
  manifestUrl,
  assetId,
  initialValues,
  initialName,
  onBack,
  onClose,
}: {
  manifest: AppManifest
  manifestUrl: string
  /** Set when editing an installed app rather than adding one. */
  assetId?: string
  initialValues?: SettingValues
  initialName?: string
  onBack?: () => void
  onClose: () => void
}) {
  const library = useLibrary()
  const run = useAction()

  const [values, setValues] = useState<SettingValues>(initialValues ?? {})
  const [name, setName] = useState(initialName ?? '')
  const [nameEdited, setNameEdited] = useState(Boolean(initialName))
  const [busy, setBusy] = useState(false)

  const defaults = useMemo(() => defaultsOf(manifest), [manifest])

  const launchUrl = useMemo(
    () =>
      buildLaunchUrl(
        manifest.launch.baseUrl,
        manifest.launch.template ?? '',
        values,
        defaults,
      ),
    [manifest, values, defaults],
  )

  // Several store apps are one generic app configured per install (the
  // RSS reader picks a feed), so the chosen option's label is what
  // tells two installs apart.
  const derivedName = useMemo(
    () => suggestedName(manifest, values),
    [manifest, values],
  )
  const effectiveName = nameEdited && name ? name : derivedName

  const onChange = useCallback((key: string, value: SettingValue) => {
    setValues((current) => {
      const next = { ...current }
      if (value === undefined || value === '') delete next[key]
      else next[key] = value
      return next
    })
  }, [])

  const install = async () => {
    setBusy(true)
    const ok = await run(
      () =>
        library.installApp({
          manifest,
          manifestUrl,
          launchUrl,
          values,
          name: effectiveName,
          ...(assetId ? { assetId } : {}),
        }),
      assetId ? 'App updated' : `${effectiveName} added`,
    )
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          marginBottom: '1rem',
        }}
      >
        {onBack && (
          <button
            type="button"
            className="app-btn app-btn-icon"
            title="Back to the app list"
            onClick={onBack}
          >
            <i className="ti ti-arrow-left" />
          </button>
        )}
        <div style={{ minWidth: 0 }}>
          <strong>{manifest.name}</strong>
          <div style={{ opacity: 0.7, fontSize: '0.8rem' }}>
            {manifest.summary ?? manifest.description}
          </div>
        </div>
      </div>

      <ManifestForm
        manifest={manifest}
        values={values}
        onChange={onChange}
      />

      <div className="app-floating" style={{ marginTop: '1rem' }}>
        <input
          type="text"
          className="app-input"
          id="app-asset-name"
          placeholder=" "
          value={effectiveName}
          onChange={(event) => {
            setNameEdited(true)
            setName(event.target.value)
          }}
        />
        <label htmlFor="app-asset-name">Name in the playlist</label>
      </div>

      <p
        style={{
          opacity: 0.55,
          fontSize: '0.75rem',
          wordBreak: 'break-all',
          margin: '0.75rem 0 0',
        }}
      >
        {launchUrl}
      </p>

      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          gap: '0.75rem',
          marginTop: '1rem',
        }}
      >
        <button
          type="button"
          className="app-btn app-btn-primary"
          disabled={busy}
          onClick={() => void install()}
        >
          <i className={`ti ti-${assetId ? 'check' : 'plus'}`} />
          <span>{assetId ? 'Save' : 'Add app'}</span>
        </button>
      </div>
    </div>
  )
}
