import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  backTo?: string;
  onBack?: () => void;
  rightSlot?: ReactNode;
  /** Hide the back arrow on desktop (lg+) where the sidebar already provides navigation. */
  hideBackOnDesktop?: boolean;
}

export function PageHeader({
  title,
  subtitle,
  backTo,
  onBack,
  rightSlot,
  hideBackOnDesktop = false,
}: PageHeaderProps) {
  const navigate = useNavigate();

  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    if (backTo) {
      navigate(backTo);
    } else {
      navigate(-1);
    }
  };

  return (
    <header
      style={{
        top: 'var(--app-top-offset, 0px)',
        paddingTop: 'var(--header-safe-pad, env(safe-area-inset-top, 0px))',
      }}
      className="sticky z-30 border-b border-stone-200/80 bg-canvas/90 backdrop-blur-md print:hidden"
    >
      <div className="mx-auto flex min-h-[56px] max-w-5xl items-center justify-between gap-2 px-4 py-1.5 lg:px-6">
        <div className="flex min-w-0 items-center gap-1.5">
          {(backTo || onBack) && (
            <button
              type="button"
              onClick={handleBack}
              aria-label="Kembali"
              className={`-ml-2.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-brand-900 hover:bg-stone-200/60 active:bg-stone-200 ${
                hideBackOnDesktop ? 'lg:hidden' : ''
              }`}
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="truncate text-[17px] font-bold tracking-tight text-brand-900">{title}</h1>
            {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
          </div>
        </div>
        {rightSlot && <div className="flex shrink-0 items-center gap-1.5">{rightSlot}</div>}
      </div>
    </header>
  );
}
