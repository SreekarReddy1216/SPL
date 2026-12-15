export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface ToastBannerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastBanner({ toasts, onDismiss }: ToastBannerProps) {
  if (toasts.length === 0) return null;
  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-gutter-xs max-w-sm w-[calc(100%-2rem)] pointer-events-none"
    >
      {toasts.map((toast) => {
        const borderCls =
          toast.type === 'error'
            ? 'border-error bg-secondary-container text-on-secondary-container'
            : toast.type === 'success'
              ? 'border-success bg-surface-card text-on-surface'
              : 'border-primary bg-surface-card text-on-surface';
        const icon =
          toast.type === 'error'
            ? 'error'
            : toast.type === 'success'
              ? 'check_circle'
              : 'info';
        const iconColor =
          toast.type === 'error'
            ? 'text-error'
            : toast.type === 'success'
              ? 'text-success'
              : 'text-primary';

        return (
          <div
            key={toast.id}
            role={toast.type === 'error' ? 'alert' : 'status'}
            className={`animate-toast-enter pointer-events-auto border-2 rounded-sm px-gutter-md py-gutter-sm shadow-xl flex items-start gap-gutter-sm ${borderCls}`}
          >
            <span className={`material-symbols-outlined text-title-md shrink-0 mt-0.5 ${iconColor}`}>
              {icon}
            </span>
            <p className="font-body text-body-md flex-1">{toast.message}</p>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="text-on-surface-muted hover:text-on-surface shrink-0"
            >
              <span className="material-symbols-outlined text-body-lg">close</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
