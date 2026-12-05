import { AlertTriangle, HelpCircle, ShieldAlert } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { type DialogTone, useDialogStore } from '@/stores/dialogStore';

const TONE_ICON: Record<DialogTone, { icon: typeof AlertTriangle; cls: string }> = {
  danger: { icon: ShieldAlert, cls: 'bg-red-50 text-danger' },
  warning: { icon: AlertTriangle, cls: 'bg-amber-50 text-amber-700' },
  brand: { icon: HelpCircle, cls: 'bg-brand-900 text-amber-400' },
};

/** Renders the single global confirm/prompt dialog. Mount once in App. */
export function DialogHost() {
  const current = useDialogStore((s) => s.current);
  const close = useDialogStore((s) => s.close);
  const [value, setValue] = useState('');
  const [touched, setTouched] = useState(false);
  const fieldId = useId();

  useEffect(() => {
    if (current?.kind === 'prompt') {
      setValue(current.options.defaultValue ?? '');
    } else {
      setValue('');
    }
    setTouched(false);
  }, [current]);

  if (!current) return null;

  const { options } = current;
  const tone: DialogTone = options.tone ?? 'brand';
  const ToneIcon = TONE_ICON[tone].icon;
  const minLength = current.kind === 'prompt' ? (current.options.minLength ?? 0) : 0;
  const trimmed = value.trim();
  const invalid = current.kind === 'prompt' && trimmed.length < minLength;

  function cancel() {
    if (!current) return;
    if (current.kind === 'confirm') current.resolve(false);
    else current.resolve(null);
    close();
  }

  function submit() {
    if (!current) return;
    if (current.kind === 'confirm') {
      current.resolve(true);
      close();
      return;
    }
    setTouched(true);
    if (invalid) return;
    current.resolve(trimmed);
    close();
  }

  return (
    <Modal open onClose={cancel} elevated>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="space-y-4"
      >
        <div className="flex items-start gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${TONE_ICON[tone].cls}`}
          >
            <ToneIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0 pt-0.5">
            <h3 className="text-base font-bold text-brand-900">{options.title}</h3>
            {options.message && <p className="mt-1 text-sm text-muted">{options.message}</p>}
          </div>
        </div>

        {options.details && options.details.length > 0 && (
          <dl className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-stone-50/70 text-sm">
            {options.details.map((d) => (
              <div key={d.label} className="flex items-center justify-between gap-3 px-3 py-2">
                <dt className="text-muted">{d.label}</dt>
                <dd className="tabular-nums text-right font-semibold text-brand-900">{d.value}</dd>
              </div>
            ))}
          </dl>
        )}

        {current.kind === 'prompt' && (
          <div className="space-y-2">
            {current.options.label && (
              <label htmlFor={fieldId} className="block text-sm font-medium text-ink">
                {current.options.label}
                {minLength > 0 ? '' : ' (opsional)'}
              </label>
            )}
            {current.options.presets && current.options.presets.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {current.options.presets.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setValue(p)}
                    className={`min-h-[36px] rounded-full border px-3 text-xs font-semibold transition ${
                      value === p
                        ? 'border-brand-900 bg-brand-900 text-white'
                        : 'border-stone-200 bg-white text-ink hover:border-stone-300'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            )}
            {current.options.multiline ? (
              <textarea
                id={fieldId}
                autoFocus
                rows={3}
                value={value}
                placeholder={current.options.placeholder}
                onChange={(e) => setValue(e.target.value)}
                className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-base text-ink placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-brand-600/30 sm:text-sm ${
                  touched && invalid ? 'border-danger' : 'border-stone-300 focus:border-brand-600'
                }`}
              />
            ) : (
              <input
                id={fieldId}
                autoFocus
                value={value}
                placeholder={current.options.placeholder}
                onChange={(e) => setValue(e.target.value)}
                className={`min-h-[44px] w-full rounded-xl border bg-white px-3.5 text-base text-ink placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-brand-600/30 sm:text-sm ${
                  touched && invalid ? 'border-danger' : 'border-stone-300 focus:border-brand-600'
                }`}
              />
            )}
            {touched && invalid && (
              <p className="text-xs font-medium text-danger">Minimal {minLength} karakter.</p>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 pt-1">
          <Button variant="outline" onClick={cancel}>
            {options.cancelLabel ?? 'Batal'}
          </Button>
          <Button type="submit" variant={tone === 'danger' ? 'danger' : 'primary'}>
            {options.confirmLabel ?? 'Ya, Lanjutkan'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
