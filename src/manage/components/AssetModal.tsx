// Which asset dialog to show. The forms themselves live next door.

import type { Asset } from '../../data/types.ts'
import { AddAsset } from './AddAssetForm.tsx'
import { EditAsset } from './EditAssetForm.tsx'

export type AssetModalMode = { kind: 'add' } | { kind: 'edit'; asset: Asset }

export function AssetModal({
  mode,
  onClose,
}: {
  mode: AssetModalMode
  onClose: () => void
}) {
  return mode.kind === 'add' ? (
    <AddAsset onClose={onClose} />
  ) : (
    <EditAsset asset={mode.asset} onClose={onClose} />
  )
}
