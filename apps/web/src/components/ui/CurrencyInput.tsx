import { useId } from 'react';

interface CurrencyInputProps {
  value: number;
  onChange: (value: number) => void;
  label?: string;
  hint?: string;
  error?: string;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  /** Upper bound; values above are clamped. */
  max?: number;
  /** Suffix instead of "Rp" prefix, e.g. "%" for percent inputs. */
  suffix?: string;
  /** Hide the "Rp" prefix (used together with `suffix`). */
  noPrefix?: boolean;
  autoFocus?: boolean;
  className?: string;
  /** Visual size; `lg` is used for prominent money fields (cash received, closing cash). */
  size?: 'md' | 'lg';
}

const formatter = new Intl.NumberFormat('id-ID');

/**
 * Mobile-first Rupiah input: numeric keypad, live thousand separators (200.000),
 * "Rp" prefix, and integer-only value.
 */
export function CurrencyInput({
  value,
  onChange,
  label,
  hint,
  error,
  placeholder = '0',
  disabled,
  id,
  max,
  suffix,
  noPrefix = false,
  autoFocus,
  className = '',
  size = 'md',
}: CurrencyInputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const display = value > 0 ? formatter.format(value) : '';

  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <label htmlFor={inputId} className="block text-sm font-medium text-ink">
          {label}
        </label>
      )}
      <div className="relative">
        {!noPrefix && (
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-muted">
            Rp
          </span>
        )}
        <input
          id={inputId}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          autoFocus={autoFocus}
          disabled={disabled}
          placeholder={placeholder}
          value={display}
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '');
            let next = digits ? Number.parseInt(digits, 10) : 0;
            if (!Number.isFinite(next)) next = 0;
            if (max !== undefined) next = Math.min(next, max);
            onChange(next);
          }}
          className={`w-full rounded-xl border bg-white font-bold tabular-nums text-brand-900 placeholder:font-normal placeholder:text-stone-400 transition focus:outline-none focus:ring-2 focus:ring-brand-600/30 disabled:cursor-not-allowed disabled:bg-stone-100 ${
            size === 'lg' ? 'min-h-[52px] text-lg' : 'min-h-[44px] text-base sm:text-sm'
          } ${noPrefix ? 'pl-3.5' : 'pl-10'} ${suffix ? 'pr-10' : 'pr-3.5'} ${
            error ? 'border-danger focus:border-danger' : 'border-stone-300 focus:border-brand-600'
          }`}
        />
        {suffix && (
          <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-muted">
            {suffix}
          </span>
        )}
      </div>
      {error && <p className="text-xs font-medium text-danger">{error}</p>}
      {!error && hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}
