// The add dialog: by URL, by upload, or from the signage app store.

import { useState } from 'react'

import { checkAssetUri, normaliseAssetUri } from '../../data/uri.ts'
import { resolveMimetype } from '../../media/mime.ts'
import { extensionPresent } from '../../platform/extension.ts'
import { AppsTab } from '../apps/AppsTab.tsx'
import { useLibrary } from '../state.tsx'
import { useAction } from '../toasts.tsx'
import { Modal } from './Modal.tsx'

export function AddAsset({ onClose }: { onClose: () => void }) {
  const library = useLibrary()
  const run = useAction()

  const [tab, setTab] = useState<'uri' | 'file' | 'apps'>('uri')
  const [uri, setUri] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const addUri = async () => {
    // "google.com" with no scheme is a relative path, and an iframe
    // would resolve it against the player and load the app inside
    // itself. Normalise first, then refuse what a browser can't load.
    const normalised = normaliseAssetUri(uri)
    const check = checkAssetUri(normalised)
    if (!check.ok) {
      setError(check.reason)
      return
    }

    setBusy(true)
    setError(null)
    // A URL can't be probed from the page (CORS), so the type comes
    // from the path. Anything that isn't obviously media is a web page,
    // which matches the renderer dispatch.
    const guessed = resolveMimetype({ name: normalised })
    const mimetype = guessed.startsWith('image/') || guessed.startsWith('video/')
      ? guessed
      : 'text/html'

    const now = Date.now()
    const ok = await run(
      () =>
        library.create({
          name: normalised.replace(/^https?:\/\//, '').slice(0, 80),
          uri: normalised,
          mimetype,
          is_enabled: true,
          start_date: new Date(now - 60_000).toISOString(),
          end_date: new Date(now + 365 * 86400_000).toISOString(),
        }),
      'Asset added',
    )
    setBusy(false)
    if (ok) onClose()
  }

  const addFiles = async () => {
    setBusy(true)
    let added = 0
    for (const file of files) {
      const ok = await run(() => library.upload(file))
      if (ok) added += 1
    }
    setBusy(false)
    if (added) onClose()
  }

  return (
    <Modal
      title="Add asset"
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
            disabled={
              busy || tab === 'apps' || (tab === 'uri' ? !uri : !files.length)
            }
            style={{ display: tab === 'apps' ? 'none' : undefined }}
            onClick={() => void (tab === 'uri' ? addUri() : addFiles())}
          >
            <i className="ti ti-plus" />
            <span>{busy ? 'Working…' : 'Add'}</span>
          </button>
        </>
      }
    >
      <div className="modal-card__body">
        <ul className="app-tabs mb-4">
          <li className="app-tab-item">
            <button
              type="button"
              className={`app-tab-link${tab === 'uri' ? ' active' : ''}`}
              onClick={() => setTab('uri')}
            >
              <i className="ti ti-link" />
              <span>URL</span>
            </button>
          </li>
          <li className="app-tab-item">
            <button
              type="button"
              className={`app-tab-link${tab === 'file' ? ' active' : ''}`}
              onClick={() => setTab('file')}
            >
              <i className="ti ti-upload" />
              <span>Upload</span>
            </button>
          </li>
          <li className="app-tab-item">
            <button
              type="button"
              className={`app-tab-link${tab === 'apps' ? ' active' : ''}`}
              onClick={() => setTab('apps')}
            >
              <i className="ti ti-apps" />
              <span>Apps</span>
            </button>
          </li>
        </ul>

        {tab === 'apps' ? (
          <AppsTab onClose={onClose} />
        ) : tab === 'uri' ? (
          <div className="app-floating">
            <input
              type="url"
              className="app-input"
              id="add-uri"
              placeholder=" "
              value={uri}
              onChange={(event) => setUri(event.target.value)}
            />
            <label htmlFor="add-uri">Asset URL</label>
            {error && (
              <p style={{ color: '#c0392b', margin: '0.5rem 0 0' }}>{error}</p>
            )}
            {!extensionPresent() && (
              <p style={{ opacity: 0.75, fontSize: '0.8rem', margin: '0.5rem 0 0' }}>
                Many sites (Google, most news sites, anything with a login)
                refuse to be embedded. Without the kiosk extension they render
                blank, and a browser gives the page no way to detect that, so
                the asset will not be skipped automatically.
              </p>
            )}
          </div>
        ) : (
          <>
            <input
              type="file"
              className="app-input"
              multiple
              accept="image/*,video/*"
              onChange={(event) => setFiles([...(event.target.files ?? [])])}
            />
            <p style={{ opacity: 0.7, fontSize: '0.8rem', marginTop: '0.5rem' }}>
              Files are checked against what this device can decode before
              they are stored.
            </p>
          </>
        )}
      </div>
    </Modal>
  )
}
