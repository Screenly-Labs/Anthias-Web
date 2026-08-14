// The .modal-overlay + .modal-card shell every dialog uses.

import { useEffect, type ReactNode } from 'react'

export function Modal({
  title,
  size,
  onClose,
  children,
  footer,
}: {
  title: string
  size?: 'sm' | 'lg'
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="modal-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className={`modal-card${size ? ` modal-card--${size}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="modal-card__header">
          <h2>{title}</h2>
          <button
            type="button"
            className="modal-card__close"
            onClick={onClose}
            aria-label="Close"
          >
            <i className="ti ti-x" />
          </button>
        </div>
        {children}
        {footer && <div className="modal-card__footer">{footer}</div>}
      </div>
    </div>
  )
}

export function ConfirmModal({
  title,
  body,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
}: {
  title: string
  body: ReactNode
  confirmLabel: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal
      title={title}
      size="sm"
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="app-btn app-btn-link" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={`app-btn ${danger ? 'app-btn-danger' : 'app-btn-primary'}`}
            onClick={onConfirm}
          >
            {danger && <i className="ti ti-trash" />}
            <span>{confirmLabel}</span>
          </button>
        </>
      }
    >
      <div className="modal-card__body">{body}</div>
    </Modal>
  )
}
