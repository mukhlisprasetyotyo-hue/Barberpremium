import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { copyText } from '@/lib/clipboard';
import { useUiStore } from '@/stores/uiStore';

interface CopyButtonProps {
  text: string;
  /** Visible label; defaults to "Salin". */
  label?: string;
  /** Toast message on success (omit to only show the inline check). */
  successMessage?: string;
  variant?: 'outline' | 'solid' | 'ghost';
  className?: string;
  /** Icon-only compact button (still 44px tap target). */
  iconOnly?: boolean;
  ariaLabel?: string;
}

/** 44px copy button with clipboard fallback and a 2-second "Tersalin ✓" state. */
export function CopyButton({
  text,
  label = 'Salin',
  successMessage,
  variant = 'outline',
  className = '',
  iconOnly = false,
  ariaLabel,
}: CopyButtonProps) {
  const showToast = useUiStore((s) => s.showToast);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  async function handleCopy() {
    const ok = await copyText(text);
    if (ok) {
      setCopied(true);
      if (successMessage) showToast(successMessage, 'success');
    } else {
      showToast('Gagal menyalin. Tekan lama teks untuk menyalin manual.', 'error');
    }
  }

  const base =
    variant === 'solid'
      ? 'bg-brand-900 text-white hover:bg-stone-800'
      : variant === 'ghost'
        ? 'bg-transparent text-brand-700 hover:bg-stone-100'
        : 'border border-stone-300 bg-white text-ink hover:bg-stone-50';

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label={ariaLabel ?? (iconOnly ? label : undefined)}
      className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition active:scale-[0.98] ${
        iconOnly ? 'min-w-[44px] px-2' : 'px-3'
      } ${base} ${copied ? '!border-emerald-300 !bg-emerald-50 !text-emerald-800' : ''} ${className}`}
    >
      {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      {!iconOnly && <span>{copied ? 'Tersalin' : label}</span>}
    </button>
  );
}
