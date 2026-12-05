import type { ReactNode } from 'react';

export interface ChipOption<T extends string> {
  value: T;
  label: string;
  /** Optional count badge. */
  count?: number;
}

/** Horizontally scrollable filter chips / segmented tabs (44px tap targets). */
export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  className = '',
  ariaLabel,
}: {
  options: Array<ChipOption<T>>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition active:scale-95 ${
              active
                ? 'border-brand-900 bg-brand-900 text-white'
                : 'border-stone-200 bg-white text-ink hover:border-stone-300'
            }`}
          >
            {opt.label}
            {opt.count !== undefined && (
              <span
                className={`rounded-full px-1.5 text-[10px] font-bold tabular-nums ${
                  active ? 'bg-white/20 text-white' : 'bg-stone-100 text-muted'
                }`}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Compact page action bar placed at the top of a sub-page (replaces the old in-page
 * h1 + kicker). Left: summary/search; right: primary action buttons.
 */
export function PageActions({
  children,
  actions,
  className = '',
}: {
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-2 ${className}`}>
      <div className="min-w-0 flex-1">{children}</div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Small uppercase section heading used above grouped lists. */
export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 px-1">
      <h2 className="text-[11px] font-bold uppercase tracking-wider text-muted">{children}</h2>
      {right}
    </div>
  );
}
