
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'

import type { Asset } from '../../data/types.ts'
import { rendererKind } from '../../player/renderers/index.ts'
import {
  humanizeDuration,
  schedulePills,
  scheduleWindow,
  type ScheduleWindow,
} from '../format.ts'

const KIND_ICONS: Record<string, string> = {
  image: 'ti-photo',
  video: 'ti-video',
  web: 'ti-world',
}

export function assetIcon(asset: Asset): string {
  return KIND_ICONS[rendererKind(asset)] ?? 'ti-world'
}

export type RowActions = {
  onToggle: (asset: Asset) => void
  onPreview: (asset: Asset) => void
  onEdit: (asset: Asset) => void
  onDelete: (asset: Asset) => void
}

export function AssetRow({
  asset,
  now,
  use24Hour,
  actions,
}: {
  asset: Asset
  now: Date
  use24Hour: boolean
  actions: RowActions
}) {
  return (
    <tr data-asset-id={asset.asset_id}>
      <RowCells asset={asset} now={now} use24Hour={use24Hour} actions={actions} />
    </tr>
  )
}

/** The same row, wired for sorting. The handle carries the listeners so
 * the buttons in the actions column stay clickable. */
export function SortableAssetRow({
  asset,
  now,
  use24Hour,
  actions,
}: {
  asset: Asset
  now: Date
  use24Hour: boolean
  actions: RowActions
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: asset.asset_id })

  return (
    <tr
      ref={setNodeRef}
      data-asset-id={asset.asset_id}
      className={isDragging ? 'is-dragging' : undefined}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
    >
      <RowCells
        asset={asset}
        now={now}
        use24Hour={use24Hour}
        actions={actions}
        handle={
          <button
            type="button"
            ref={setActivatorNodeRef}
            className="drag-handle"
            aria-label={`Reorder ${asset.name ?? 'asset'}`}
            {...attributes}
            {...listeners}
          >
            <i className="ti ti-grip-vertical" aria-hidden="true" />
          </button>
        }
      />
    </tr>
  )
}

function RowCells({
  asset,
  now,
  use24Hour,
  actions,
  handle,
}: {
  asset: Asset
  now: Date
  use24Hour: boolean
  actions: RowActions
  handle?: React.ReactNode
}) {
  const pills = schedulePills(asset, use24Hour)
  const window = scheduleWindow(asset, now)

  return (
    <>
      <td data-label="Name" data-no-label>
        <div className="asset-cell-name">
          {handle}
          <span className="asset-cell-name__icon">
            <i className={`ti ${assetIcon(asset)}`} />
          </span>
          <span className="asset-cell-name__title">
            <span className="asset-cell-name__primary" title={asset.name ?? ''}>
              {asset.name}
            </span>
            {pills.length > 0 && (
              <span className="schedule-chips">
                {pills.map((pill) => (
                  <span
                    key={`${pill.kind}-${pill.label}`}
                    className={`schedule-chip schedule-chip--${pill.kind}`}
                  >
                    <i className={`ti ${pillIcon(pill.kind)}`} />
                    <span>{pill.label}</span>
                  </span>
                ))}
              </span>
            )}
          </span>
        </div>
      </td>

      <td data-label="Schedule window">
        <ScheduleCell window={window} />
      </td>

      <td data-label="Duration">{humanizeDuration(asset.duration)}</td>

      <td data-label="Enabled">
        {asset.is_processing ? (
          <span className="processing-pill">
            <i className="ti ti-refresh" />
            Processing
          </span>
        ) : (
          <div className="app-check app-switch activity-toggle m-0">
            <input
              type="checkbox"
              className="app-check-input"
              checked={asset.is_enabled}
              aria-label="Toggle active"
              onChange={() => actions.onToggle(asset)}
            />
          </div>
        )}
      </td>

      <td className="text-right" data-label="Actions">
        <div className="action-group">
          <IconButton
            title="Preview"
            icon="ti-eye"
            onClick={() => actions.onPreview(asset)}
          />
          <IconButton
            title="Edit"
            icon="ti-pencil"
            onClick={() => actions.onEdit(asset)}
          />
          <IconButton
            title="Delete"
            icon="ti-trash"
            onClick={() => actions.onDelete(asset)}
          />
        </div>
      </td>
    </>
  )
}

/** What follows the cursor during a drag. Rendered in a portal outside
 * the table, so it can be a card rather than a table row: the whole
 * point of a custom overlay is that it doesn't have to obey the
 * geometry of the thing it came from. */
export function AssetDragPreview({
  asset,
  use24Hour,
}: {
  asset: Asset
  use24Hour: boolean
}) {
  const pills = schedulePills(asset, use24Hour)

  return (
    <div className="asset-drag-preview">
      <i className="ti ti-grip-vertical asset-drag-preview__grip" />
      <span className="asset-cell-name__icon">
        <i className={`ti ${assetIcon(asset)}`} />
      </span>
      <div className="asset-drag-preview__text">
        <strong>{asset.name}</strong>
        {pills.length > 0 && (
          <span className="schedule-chips">
            {pills.slice(0, 3).map((pill) => (
              <span
                key={`${pill.kind}-${pill.label}`}
                className={`schedule-chip schedule-chip--${pill.kind}`}
              >
                <span>{pill.label}</span>
              </span>
            ))}
          </span>
        )}
      </div>
      <span className="asset-drag-preview__duration">
        {humanizeDuration(asset.duration)}
      </span>
    </div>
  )
}

function ScheduleCell({ window }: { window: ScheduleWindow }) {
  return (
    <div className={`schedule-window schedule-window--${window.kind}`}>
      <div className="schedule-window__dot" aria-hidden="true" />
      <div>
        <p className="schedule-window__primary">{window.primary}</p>
        {window.secondary && (
          <p className="schedule-window__secondary">{window.secondary}</p>
        )}
      </div>
    </div>
  )
}

function IconButton({
  title,
  icon,
  onClick,
}: {
  title: string
  icon: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="app-btn app-btn-icon"
      title={title}
      onClick={onClick}
    >
      <i className={`ti ${icon}`} />
    </button>
  )
}

function pillIcon(kind: string): string {
  if (kind === 'all') return 'ti-calendar-check'
  if (kind === 'time') return 'ti-clock'
  return 'ti-calendar-event'
}
