//
// The preview runs the same renderer the player uses, so what an
// operator sees here cannot disagree with what goes on the screen. That
// includes the failure: an asset the device can't decode fails in the
// preview too, with the same message.

import { useEffect, useRef, useState } from 'react'

import type { Asset } from '../../data/types.ts'
import { createRenderer } from '../../player/renderers/index.ts'
import { useSettings } from '../state.tsx'
import { Modal } from './Modal.tsx'

export function PreviewModal({
  asset,
  onClose,
}: {
  asset: Asset
  onClose: () => void
}) {
  const settings = useSettings()
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  // Read through a ref so the effect doesn't depend on the settings
  // object. Every write to the document clones it, so depending on it
  // directly restarted the preview from the beginning whenever anything
  // else wrote, which looks like a glitch to whoever is watching it.
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const controller = new AbortController()
    const renderer = createRenderer(asset, {
      settings: settingsRef.current,
      onError: (message) => setFailure(message),
    })
    host.replaceChildren(renderer.element)

    void (async () => {
      try {
        await renderer.prepare(controller.signal)
        if (controller.signal.aborted) return
        await renderer.play(controller.signal)
      } catch (err) {
        if (!controller.signal.aborted) setFailure(String(err))
      }
    })()

    return () => {
      controller.abort()
      renderer.destroy()
    }
  }, [asset])

  return (
    <Modal title={asset.name ?? 'Preview'} size="lg" onClose={onClose}>
      <div className="modal-card__body">
        <div
          ref={hostRef}
          style={{
            width: '100%',
            aspectRatio: '16 / 9',
            background: '#000',
            borderRadius: 'var(--radius-md, 8px)',
            overflow: 'hidden',
          }}
        />
        {failure && (
          <p style={{ marginTop: '0.75rem', color: '#c0392b' }}>{failure}</p>
        )}
        <p style={{ marginTop: '0.75rem', opacity: 0.6, fontSize: '0.8rem' }}>
          {asset.uri}
        </p>
      </div>
    </Modal>
  )
}
