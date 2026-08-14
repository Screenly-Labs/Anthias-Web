
import { useCallback, useState } from 'react'

import type { Asset } from '../../data/types.ts'
import { AssetModal, type AssetModalMode } from '../components/AssetModal.tsx'
import { AssetTable } from '../components/AssetTable.tsx'
import { ConfirmModal } from '../components/Modal.tsx'
import { PreviewModal } from '../components/PreviewModal.tsx'
import { useAssets, useLibrary, useNow, useSettings } from '../state.tsx'
import { usePageTitle } from '../useTitle.ts'
import { useAction } from '../toasts.tsx'

export function Home() {
  const assets = useAssets()
  const settings = useSettings()
  const library = useLibrary()
  const run = useAction()
  const now = useNow()
  usePageTitle('Schedule Overview')

  const [modal, setModal] = useState<AssetModalMode | null>(null)
  const [preview, setPreview] = useState<Asset | null>(null)
  const [pendingDelete, setPendingDelete] = useState<Asset | null>(null)

  const onToggle = useCallback(
    (asset: Asset) => {
      void run(() => library.setEnabled(asset.asset_id, !asset.is_enabled))
    },
    [library, run],
  )

  const onReorder = useCallback(
    (orderedIds: string[]) => {
      void run(() => library.reorder(orderedIds))
    },
    [library, run],
  )

  const confirmDelete = useCallback(() => {
    if (!pendingDelete) return
    const asset = pendingDelete
    setPendingDelete(null)
    void run(() => library.remove(asset.asset_id), 'Asset deleted')
  }, [pendingDelete, library, run])

  return (
    <div className="app-container">
      <div className="page-header-bar">
        <div className="page-header-bar__title">
          <h1 className="page-header">Schedule Overview</h1>
          <p className="page-header-bar__lede">
            {settings.player_name ? (
              <>
                <strong>{settings.player_name}</strong> ·{' '}
              </>
            ) : null}
            Manage what plays on this screen.
          </p>
        </div>
        <div className="page-header-bar__actions">
          <button
            type="button"
            id="add-asset-button"
            className="app-btn app-btn-primary app-btn-pill"
            onClick={() => setModal({ kind: 'add' })}
          >
            <i className="ti ti-plus" />
            <span>Add Asset</span>
          </button>
        </div>
      </div>

      <AssetTable
        assets={assets}
        now={now}
        use24Hour={settings.use_24_hour_clock}
        onReorder={onReorder}
        onAdd={() => setModal({ kind: 'add' })}
        onToggle={onToggle}
        onPreview={setPreview}
        onEdit={(asset) => setModal({ kind: 'edit', asset })}
        onDelete={setPendingDelete}
      />

      {modal && (
        <AssetModal mode={modal} onClose={() => setModal(null)} />
      )}

      {preview && (
        <PreviewModal asset={preview} onClose={() => setPreview(null)} />
      )}

      {pendingDelete && (
        <ConfirmModal
          title="Delete asset?"
          confirmLabel="Delete"
          danger
          body={
            <p className="m-0">
              You&apos;re about to delete{' '}
              <strong>{pendingDelete.name || 'this asset'}</strong>. This
              action cannot be undone.
            </p>
          }
          onConfirm={confirmDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </div>
  )
}
