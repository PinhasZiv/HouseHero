import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { errorMessage } from '../lib/errors'

interface ToastAction {
  label: string
  run: () => void | Promise<void>
}

interface ToastMessage {
  id: number
  text: string
  tone: 'info' | 'error' | 'success'
  actions: ToastAction[]
}

interface ShowOptions {
  /** One action (Undo), kept for the callers that only ever offer one. */
  action?: ToastAction
  /** Several, in reading order - "Undo · Who else?" after a completion. */
  actions?: ToastAction[]
  tone?: ToastMessage['tone']
}

interface ToastContextValue {
  show: (text: string, options?: ShowOptions) => void
  showError: (cause: unknown) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

const VISIBLE_MS = 6000

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const timer = useRef<number>()

  const show = useCallback<ToastContextValue['show']>((text, options) => {
    window.clearTimeout(timer.current)
    const id = Date.now()
    const actions = options?.actions ?? (options?.action ? [options.action] : [])
    setToast({ id, text, tone: options?.tone ?? 'info', actions })
    // A toast that disappears while you reach for it is worse than not
    // offering an undo at all, so the window is generous.
    timer.current = window.setTimeout(() => setToast((current) => (current?.id === id ? null : current)), VISIBLE_MS)
  }, [])

  const showError = useCallback(
    (cause: unknown) => {
      show(errorMessage(cause), { tone: 'error' })
    },
    [show],
  )

  const value = useMemo(() => ({ show, showError }), [show, showError])

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast && (
        <div key={toast.id} className={`toast toast-${toast.tone} toast-enter`} role="status" aria-live="polite">
          <span>{toast.text}</span>
          {toast.actions.map((action, index) => (
            <button
              key={action.label}
              type="button"
              className={index === 0 ? 'toast-action' : 'toast-action toast-action-next'}
              onClick={() => {
                setToast(null)
                void action.run()
              }}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </ToastContext.Provider>
  )
}

export function useToast(): ToastContextValue {
  const value = useContext(ToastContext)
  if (!value) throw new Error('useToast must be used inside ToastProvider')
  return value
}
