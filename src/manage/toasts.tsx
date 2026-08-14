// Toast stack.
//
// Confined to the management UI. The playback view is a screen on a
// wall: a toast there is a notification nobody asked for, shown to
// whoever walks past, on top of the content the device exists to
// display.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useLocation } from 'react-router-dom'

export type ToastKind = 'success' | 'error' | 'info'

type Toast = {
  id: number
  kind: ToastKind
  message: string
}

const DISMISS_AFTER_MS = 6000

type ToastApi = {
  push: (message: string, kind?: ToastKind) => void
  dismiss: (id: number) => void
}

const ToastContext = createContext<ToastApi | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const nextId = useRef(1)
  const onManagementUI = useLocation().pathname.startsWith('/manage')

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id))
  }, [])

  const push = useCallback(
    (message: string, kind: ToastKind = 'info') => {
      // Dropped rather than queued: a toast that surfaced later, out of
      // context, would be worse than the one nobody saw.
      if (!onManagementUI) return

      const id = nextId.current++
      setItems((current) => [...current, { id, kind, message }])
      setTimeout(() => dismiss(id), DISMISS_AFTER_MS)
    },
    [dismiss, onManagementUI],
  )

  // Leaving for playback clears whatever is still on screen, so a toast
  // can't outlive the route that raised it.
  useEffect(() => {
    if (!onManagementUI) setItems([])
  }, [onManagementUI])

  const api = useMemo(() => ({ push, dismiss }), [push, dismiss])

  return (
    <ToastContext.Provider value={api}>
      {children}
      {onManagementUI && (
        <div className="app-toast-stack" aria-live="polite" aria-atomic="true">
          {items.map((toast) => (
            <div
              key={toast.id}
              className={`app-toast app-toast--${toast.kind}`}
              role="status"
            >
              <i className={`ti ${iconFor(toast.kind)}`} />
              <span className="app-toast__msg">{toast.message}</span>
              <button
                type="button"
                className="app-toast__close"
                onClick={() => dismiss(toast.id)}
                aria-label="Dismiss"
              >
                <i className="ti ti-x" />
              </button>
            </div>
          ))}
        </div>
      )}
    </ToastContext.Provider>
  )
}

function iconFor(kind: ToastKind): string {
  if (kind === 'error') return 'ti-alert-triangle-filled'
  if (kind === 'success') return 'ti-circle-check-filled'
  return 'ti-info-circle-filled'
}

export function useToasts(): ToastApi {
  const api = useContext(ToastContext)
  if (!api) throw new Error('useToasts outside ToastProvider')
  return api
}

/** Runs an action, turning a thrown error into an error toast. Returns
 * whether it succeeded, so callers can close a modal only on success. */
export function useAction(): (
  action: () => Promise<unknown>,
  successMessage?: string,
) => Promise<boolean> {
  const { push } = useToasts()

  return useCallback(
    async (action, successMessage) => {
      try {
        await action()
        if (successMessage) push(successMessage, 'success')
        return true
      } catch (err) {
        push(messageOf(err), 'error')
        return false
      }
    },
    [push],
  )
}

function messageOf(err: unknown): string {
  if (err && typeof err === 'object' && 'suggestion' in err) {
    const withSuggestion = err as { message?: string; suggestion?: string }
    return `${withSuggestion.message ?? 'Failed'} ${withSuggestion.suggestion ?? ''}`.trim()
  }
  return err instanceof Error ? err.message : String(err)
}
