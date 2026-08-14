// Two sections,
// enabled above inactive, with drag-to-reorder on the enabled one.
//
// Sorting is dnd-kit,
// because the overlay is the point: a card that follows the cursor,
// rendered in a portal, instead of a table row tinted in place. It also
// brings keyboard reordering along for free.

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { restrictToVerticalAxis } from '@dnd-kit/modifiers'
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'

import type { Asset } from '../../data/types.ts'
import {
  AssetDragPreview,
  AssetRow,
  SortableAssetRow,
  type RowActions,
} from './AssetRow.tsx'

export function AssetTable({
  assets,
  now,
  use24Hour,
  onReorder,
  onAdd,
  onToggle,
  onPreview,
  onEdit,
  onDelete,
}: {
  assets: Asset[]
  now: Date
  use24Hour: boolean
  onReorder: (orderedIds: string[]) => void
  onAdd: () => void
  onToggle: (asset: Asset) => void
  onPreview: (asset: Asset) => void
  onEdit: (asset: Asset) => void
  onDelete: (asset: Asset) => void
}) {
  const enabled = useMemo(
    () => assets.filter((asset) => asset.is_enabled),
    [assets],
  )
  const inactive = useMemo(
    () => assets.filter((asset) => !asset.is_enabled),
    [assets],
  )

  const actions: RowActions = { onToggle, onPreview, onEdit, onDelete }
  const [dragging, setDragging] = useState<Asset | null>(null)

  // The drop has to be applied locally straight away. Persisting is a
  // round trip through the document store, and until it lands the props
  // still carry the old order: dnd-kit drops its transforms, the rows
  // snap back to where they started, and then jump again when the write
  // arrives. Holding the new order here bridges those two frames.
  const [pendingOrder, setPendingOrder] = useState<string[] | null>(null)

  const ordered = useMemo(() => {
    if (!pendingOrder) return enabled

    const byId = new Map(enabled.map((asset) => [asset.asset_id, asset]))
    const known = pendingOrder
      .map((id) => byId.get(id))
      .filter((asset): asset is Asset => Boolean(asset))
    // Anything added while the write was in flight keeps its place at
    // the end rather than disappearing.
    const rest = enabled.filter((asset) => !pendingOrder.includes(asset.asset_id))
    return [...known, ...rest]
  }, [enabled, pendingOrder])

  useEffect(() => {
    if (!pendingOrder) return
    const settled =
      enabled.length === pendingOrder.length &&
      enabled.every((asset, index) => asset.asset_id === pendingOrder[index])
    if (settled) setPendingOrder(null)
  }, [enabled, pendingOrder])

  // A small distance before a drag starts, so a click on the handle
  // still reads as a click and the row's own buttons stay usable.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  )

  const onDragStart = useCallback(
    (event: DragStartEvent) => {
      setDragging(
        ordered.find((asset) => asset.asset_id === event.active.id) ?? null,
      )
    },
    [ordered],
  )

  const onDragEnd = useCallback(
    (event: DragEndEvent) => {
      setDragging(null)

      const { active, over } = event
      if (!over || active.id === over.id) return

      const from = ordered.findIndex((asset) => asset.asset_id === active.id)
      const to = ordered.findIndex((asset) => asset.asset_id === over.id)
      if (from === -1 || to === -1) return

      const reordered = arrayMove(ordered, from, to)
      setPendingOrder(reordered.map((asset) => asset.asset_id))

      // play_order spans the whole playlist, so the disabled assets are
      // appended in their existing order rather than being shuffled to
      // the front.
      onReorder([
        ...reordered.map((asset) => asset.asset_id),
        ...inactive.map((asset) => asset.asset_id),
      ])
    },
    [ordered, inactive, onReorder],
  )

  return (
    <div className="flex flex-col gap-4">
      <section className="surface surface--active">
        <header className="surface__header">
          <h2>
            <i className="ti ti-toggle-right mr-2" />
            Enabled
          </h2>
          <span className="surface__count">
            {enabled.length} item{enabled.length === 1 ? '' : 's'}
          </span>
        </header>

        {ordered.length ? (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis]}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onDragCancel={() => setDragging(null)}
          >
            <table className="asset-table">
              <Head />
              <tbody id="active-rows">
                <SortableContext
                  items={ordered.map((asset) => asset.asset_id)}
                  strategy={verticalListSortingStrategy}
                >
                  {ordered.map((asset) => (
                    <SortableAssetRow
                      key={asset.asset_id}
                      asset={asset}
                      now={now}
                      use24Hour={use24Hour}
                      actions={actions}
                    />
                  ))}
                </SortableContext>
              </tbody>
            </table>

            {/* No drop animation: the drop reorders the list, so the
                node the overlay would animate back into has already
                moved, the animation never resolves, and the clone stays
                on screen. The row is in its new place by then anyway. */}
            <DragOverlay dropAnimation={null}>
              {dragging && (
                <AssetDragPreview asset={dragging} use24Hour={use24Hour} />
              )}
            </DragOverlay>
          </DndContext>
        ) : (
          <EmptyAssets isActive onAdd={onAdd} />
        )}
      </section>

      <section className="surface">
        <header className="surface__header">
          <h2>
            <i className="ti ti-player-pause mr-2" />
            Inactive
          </h2>
          <span className="surface__count">
            {inactive.length} item{inactive.length === 1 ? '' : 's'}
          </span>
        </header>

        {inactive.length ? (
          <table className="asset-table">
            <Head />
            <tbody>
              {inactive.map((asset) => (
                <AssetRow
                  key={asset.asset_id}
                  asset={asset}
                  now={now}
                  use24Hour={use24Hour}
                  actions={actions}
                />
              ))}
            </tbody>
          </table>
        ) : (
          <EmptyAssets isActive={false} onAdd={onAdd} />
        )}
      </section>
    </div>
  )
}

function Head() {
  return (
    <thead>
      <tr>
        <th scope="col">Name</th>
        <th scope="col" style={{ width: '28%' }}>
          Schedule window
        </th>
        <th scope="col" style={{ width: '10%' }}>
          Duration
        </th>
        <th scope="col" style={{ width: '8%' }}>
          Enabled
        </th>
        <th scope="col" style={{ width: '14%' }} className="text-right">
          Actions
        </th>
      </tr>
    </thead>
  )
}

function EmptyAssets({
  isActive,
  onAdd,
}: {
  isActive: boolean
  onAdd: () => void
}) {
  return (
    <div className="empty-state">
      <div className="empty-state__icon">
        <i className={`ti ti-${isActive ? 'playlist' : 'archive'}`} />
      </div>
      <p className="empty-state__title">
        {isActive ? 'No active assets' : 'No inactive assets'}
      </p>
      <p className="empty-state__description">
        {isActive
          ? 'Assets you toggle on appear here and play on the screen.'
          : "Assets you toggle off, or that haven't been enabled yet, appear here."}
      </p>
      <a
        href="#"
        onClick={(event) => {
          event.preventDefault()
          onAdd()
        }}
      >
        <i className="ti ti-plus mr-1" />
        Add an asset
      </a>
    </div>
  )
}
