import { AlertCircle, Crown, Inbox, Lock, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { ApiRequestError } from '@/lib/apiClient';

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center rounded-2xl border border-dashed border-stone-300 bg-white px-5 py-10 text-center ${className}`}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-stone-100 text-stone-500">
        {icon ?? <Inbox className="h-6 w-6" />}
      </div>
      <p className="mt-3 text-sm font-bold text-brand-900">{title}</p>
      {description && <p className="mt-1 max-w-xs text-xs text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Human-friendly message for an unknown error (network vs API). */
export function describeError(error: unknown, fallback = 'Terjadi kesalahan saat memuat data.'): string {
  if (error instanceof ApiRequestError) return error.message;
  if (error instanceof TypeError) return 'Tidak dapat terhubung ke server. Periksa koneksi internet Anda.';
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function ErrorState({
  error,
  message,
  onRetry,
  retrying = false,
  className = '',
  compact = false,
}: {
  error?: unknown;
  message?: string;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
  compact?: boolean;
}) {
  const text = message ?? describeError(error);
  return (
    <div
      role="alert"
      className={`flex flex-col items-center rounded-2xl border border-red-200 bg-red-50/60 text-center ${
        compact ? 'px-4 py-5' : 'px-5 py-8'
      } ${className}`}
    >
      <AlertCircle className="h-6 w-6 text-danger" />
      <p className="mt-2 text-sm font-bold text-red-900">Gagal memuat data</p>
      <p className="mt-0.5 max-w-xs text-xs text-red-800/80">{text}</p>
      {onRetry && (
        <Button
          size="sm"
          variant="outline"
          className="mt-3"
          loading={retrying}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          onClick={onRetry}
        >
          Coba Lagi
        </Button>
      )}
    </div>
  );
}

/** Placeholder rows matching the grouped-list style. */
export function ListSkeleton({ rows = 4, className = '' }: { rows?: number; className?: string }) {
  return (
    <Card padded={false} className={`divide-y divide-stone-100 overflow-hidden ${className}`}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3.5">
          <Skeleton className="h-10 w-10 shrink-0 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </Card>
  );
}

/** Grid of KPI placeholders. */
export function StatSkeleton({ count = 4, className = '' }: { count?: number; className?: string }) {
  return (
    <div className={`grid grid-cols-2 gap-2.5 sm:grid-cols-4 ${className}`}>
      {Array.from({ length: count }).map((_, i) => (
        <Skeleton key={i} className="h-[76px] rounded-2xl" />
      ))}
    </div>
  );
}

/**
 * Upgrade prompt for plan-gated features. Owners get a CTA to /billing;
 * other roles are told to contact the Owner (they can't access billing).
 */
export function PlanGateCard({
  title,
  planName,
  description,
  benefits = [],
  isOwner,
  className = '',
}: {
  title: string;
  planName: 'Bisnis' | 'Enterprise';
  description?: string;
  benefits?: string[];
  isOwner: boolean;
  className?: string;
}) {
  return (
    <Card className={`mx-auto max-w-lg space-y-4 text-center ${className}`}>
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-900 text-amber-400">
        <Lock className="h-6 w-6" />
      </div>
      <div>
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
          <Crown className="h-3 w-3" /> Paket {planName}
        </span>
        <h2 className="mt-2 text-lg font-bold text-brand-900">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {benefits.length > 0 && (
        <ul className="space-y-1.5 rounded-xl bg-stone-50 p-3 text-left text-sm text-ink">
          {benefits.map((b) => (
            <li key={b} className="flex gap-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600" />
              <span>{b}</span>
            </li>
          ))}
        </ul>
      )}
      {isOwner ? (
        <Link
          to="/billing"
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white transition hover:bg-brand-700 active:scale-[0.98]"
        >
          <Crown className="h-4 w-4" />
          Upgrade ke Paket {planName}
        </Link>
      ) : (
        <p className="rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-xs text-muted">
          Fitur ini belum aktif di paket barbershop Anda. Hubungi <strong>Pemilik</strong> untuk
          upgrade ke Paket {planName}.
        </p>
      )}
    </Card>
  );
}

/** Shown when a role navigates to a page it isn't allowed to use. */
export function AccessDeniedState({ homeTo = '/' }: { homeTo?: string }) {
  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <EmptyState
        icon={<Lock className="h-6 w-6" />}
        title="Akses tidak tersedia"
        description="Halaman ini tidak termasuk dalam hak akses akun Anda. Hubungi Pemilik bila Anda membutuhkannya."
        action={
          <Link
            to={homeTo}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-brand-900 px-5 text-sm font-semibold text-white hover:bg-stone-800"
          >
            Kembali ke Beranda
          </Link>
        }
      />
    </div>
  );
}
