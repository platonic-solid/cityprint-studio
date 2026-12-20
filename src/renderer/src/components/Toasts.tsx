import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import { useApp } from '@/state'

export function Toasts() {
  const { toasts, dismissToast } = useApp()
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast--${toast.kind}`}>
          <span className="toast-icon">
            {toast.kind === 'error' ? <AlertCircle size={16} /> : toast.kind === 'success' ? <CheckCircle2 size={16} /> : <Info size={16} />}
          </span>
          <div className="toast-copy">
            <strong>{toast.title}</strong>
            {toast.message && <p>{toast.message}</p>}
          </div>
          <button type="button" onClick={() => dismissToast(toast.id)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}
