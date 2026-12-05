import {
  forwardRef,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useId,
} from 'react';

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  hint?: string;
  children: ReactNode;
  wrapperClassName?: string;
}

/** Labelled native select with 44px height and no iOS zoom. */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, error, hint, className = '', id, children, wrapperClassName = '', ...props },
  ref,
) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <div className={`space-y-1.5 ${wrapperClassName}`}>
      {label && (
        <label htmlFor={selectId} className="block text-sm font-medium text-ink">
          {label}
        </label>
      )}
      <select
        ref={ref}
        id={selectId}
        aria-invalid={error ? true : undefined}
        className={`min-h-[44px] w-full rounded-xl border bg-white px-3 text-base text-ink focus:outline-none focus:ring-2 focus:ring-brand-600/30 disabled:cursor-not-allowed disabled:bg-stone-100 sm:text-sm ${
          error ? 'border-danger' : 'border-stone-300 focus:border-brand-600'
        } ${className}`}
        {...props}
      >
        {children}
      </select>
      {error && <p className="text-xs font-medium text-danger">{error}</p>}
      {!error && hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
});

/** Labelled textarea matching Input styles. */
export function Textarea({
  label,
  hint,
  className = '',
  id,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string; hint?: string }) {
  const autoId = useId();
  const taId = id ?? autoId;
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={taId} className="block text-sm font-medium text-ink">
          {label}
        </label>
      )}
      <textarea
        id={taId}
        rows={3}
        className={`w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-base text-ink placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/30 sm:text-sm ${className}`}
        {...props}
      />
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}
