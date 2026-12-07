import { RotateCcw, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'ok' | 'info' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className="toast-item ya-glass-strong">
          <span
            className={`ya-dot ${
              toast.tone === 'error' ? 'error' : toast.tone === 'ok' ? 'success' : 'primary'
            }`}
          />
          <span className="toast-text">{toast.text}</span>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                toast.onAction?.();
                onDismiss(toast.id);
              }}
            >
              <RotateCcw size={13} strokeWidth={2} />
              <span>{toast.actionLabel}</span>
            </button>
          )}
          <button
            type="button"
            className="toast-close"
            onClick={() => onDismiss(toast.id)}
            aria-label="关闭通知"
          >
            <X size={13} strokeWidth={2} />
          </button>
        </div>
      ))}
    </div>
  );
}
