import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface OverlayProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  /** Optional one-line description under the title. */
  description?: string;
  children: ReactNode;
  /** Render above other sheets/modals (e.g. confirm dialog opened from a sheet). */
  elevated?: boolean;
  /** Sticky action area pinned to the bottom of the sheet/modal (primary buttons). */
  footer?: ReactNode;
}

let openOverlays = 0;

/** Locks body scroll while at least one overlay is open, and closes on Escape. */
function useOverlayBehavior(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    openOverlays += 1;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      openOverlays = Math.max(0, openOverlays - 1);
      if (openOverlays === 0) document.body.style.overflow = '';
    };
  }, [open, onClose]);
}

function OverlayHeader({
  title,
  description,
  onClose,
}: {
  title?: string;
  description?: string;
  onClose: () => void;
}) {
  if (!title) return null;
  return (
    <div className="mb-4 flex items-start justify-between gap-2">
      <div className="min-w-0 pt-1.5">
        <h3 className="text-lg font-bold leading-tight text-brand-900">{title}</h3>
        {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup"
        className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-stone-100 hover:text-ink"
      >
        <X className="h-5 w-5" />
      </button>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  elevated = false,
  footer,
}: OverlayProps) {
  useOverlayBehavior(open, onClose);
  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 ${elevated ? 'z-[85]' : 'z-50'} flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]`}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="overflow-y-auto p-5">
          <OverlayHeader title={title} description={description} onClose={onClose} />
          {children}
        </div>
        {footer && <div className="border-t border-stone-100 bg-white p-4">{footer}</div>}
      </div>
    </div>
  );
}

export function BottomSheet({
  open,
  onClose,
  title,
  description,
  children,
  elevated = false,
  footer,
}: OverlayProps) {
  useOverlayBehavior(open, onClose);
  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 ${elevated ? 'z-[85]' : 'z-50'} flex items-end justify-center bg-black/50 sm:items-center sm:p-4`}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl">
        <div className={`overflow-y-auto p-5 ${footer ? '' : 'pb-safe'}`}>
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-stone-200 sm:hidden" />
          <OverlayHeader title={title} description={description} onClose={onClose} />
          {children}
        </div>
        {footer && (
          <div className="pb-safe border-t border-stone-100 bg-white">
            <div className="p-4">{footer}</div>
          </div>
        )}
      </div>
    </div>
  );
}
