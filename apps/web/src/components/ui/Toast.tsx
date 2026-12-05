import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useUiStore } from '@/stores/uiStore';

export function ToastContainer() {
  const toasts = useUiStore((s) => s.toasts);
  const dismissToast = useUiStore((s) => s.dismissToast);

  return (
    <div
      role="status"
      aria-live="polite"
      style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
      className="pointer-events-none fixed inset-x-3 z-[95] flex flex-col gap-2 sm:left-auto sm:right-4 sm:w-full sm:max-w-sm print:hidden"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border py-1 pl-3.5 pr-1 text-sm shadow-lg ${
            t.tone === 'success'
              ? 'border-green-200 bg-green-50 text-green-900'
              : t.tone === 'error'
                ? 'border-red-200 bg-red-50 text-red-900'
                : 'border-stone-200 bg-white text-ink'
          }`}
        >
          {t.tone === 'success' ? (
            <CheckCircle2 className="mt-2.5 h-4 w-4 shrink-0 text-success" />
          ) : t.tone === 'error' ? (
            <XCircle className="mt-2.5 h-4 w-4 shrink-0 text-danger" />
          ) : (
            <Info className="mt-2.5 h-4 w-4 shrink-0 text-brand-600" />
          )}
          <span className="flex-1 py-2 font-medium">{t.message}</span>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg opacity-60 hover:opacity-100"
            aria-label="Tutup notifikasi"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
