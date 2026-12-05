import { formatRupiah } from '@barbersuite/shared';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  Building2,
  CalendarClock,
  ChevronRight,
  Clock,
  ExternalLink,
  Plus,
  Receipt,
  ReceiptText,
  Settings,
  Tv,
  Wallet,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/apiClient';
import {
  formatDateLongId,
  formatTimeId,
  getLocalMonthStartIso,
  getLocalTodayIso,
} from '@/lib/date';
import { paymentMethodLabel, trxStatus } from '@/lib/labels';
import { type MeResponse, useAuthStore } from '@/stores/authStore';

interface DashboardReport {
  summary: {
    totalRevenue: number;
    totalExpenses: number;
    netProfit: number;
    trxCount: number;
  };
}

interface RecentTrxItem {
  id: string;
  trxNumber: string;
  customerName: string | null;
  barberName: string;
  paymentMethod: string;
  total: number;
  status: string;
  createdAt: string;
}

function MiniStat({
  label,
  value,
  hint,
  className = '',
  valueClassName = 'text-brand-900',
}: {
  label: string;
  value: string;
  hint?: string;
  className?: string;
  valueClassName?: string;
}) {
  return (
    <Card className={`p-3 sm:p-3.5 ${className}`}>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted sm:text-[11px]">
        {label}
      </p>
      <p className={`tabular-nums mt-1 truncate text-sm font-bold sm:text-lg ${valueClassName}`}>
        {value}
      </p>
      {hint && <p className="mt-0.5 truncate text-[11px] text-muted">{hint}</p>}
    </Card>
  );
}

export function OverviewPage({ me }: { me: MeResponse }) {
  const navigate = useNavigate();
  const { subscription, branches, tenant } = me;
  const activeBranchId = useAuthStore((s) => s.session?.activeBranchId) ?? branches[0]?.id ?? '';
  const setActiveBranchId = useAuthStore((s) => s.setActiveBranchId);
  const isOwner = me.user.baseRole === 'owner';

  // Owners default to consolidated "all" view on mobile hero, or can filter to a specific branch
  // while keeping KPIs and Recent Transactions consistent and without storing 'all' in authStore.
  const [ownerScope, setOwnerScope] = useState<'all' | 'branch'>('all');

  const effectiveBranchId = isOwner
    ? ownerScope === 'all'
      ? ''
      : activeBranchId
    : activeBranchId;
  const branchParam = effectiveBranchId ? `&branchId=${effectiveBranchId}` : '';
  const scopeKey = effectiveBranchId || 'all';
  const selectedBranch = branches.find((b) => b.id === effectiveBranchId);

  const todayIso = getLocalTodayIso();
  const monthStartIso = getLocalMonthStartIso();

  const todayReport = useQuery({
    queryKey: ['dashboard', 'today', todayIso, scopeKey],
    queryFn: () =>
      apiFetch<DashboardReport>(
        `/api/v1/reports/summary?from=${todayIso}&to=${todayIso}${branchParam}`,
      ),
    enabled: isOwner || Boolean(activeBranchId),
  });

  const monthReport = useQuery({
    queryKey: ['dashboard', 'month', monthStartIso, todayIso, scopeKey],
    queryFn: () =>
      apiFetch<DashboardReport>(
        `/api/v1/reports/summary?from=${monthStartIso}&to=${todayIso}${branchParam}`,
      ),
    enabled: isOwner || Boolean(activeBranchId),
  });

  const recentTrxQuery = useQuery({
    queryKey: ['dashboard', 'recent-trx', scopeKey],
    queryFn: () =>
      apiFetch<{ transactions: RecentTrxItem[] }>(
        `/api/v1/pos/transactions${effectiveBranchId ? `?branchId=${effectiveBranchId}` : ''}`,
      ),
    enabled: isOwner || Boolean(activeBranchId),
  });

  const recentTransactions = (recentTrxQuery.data?.transactions ?? []).slice(0, 5);
  const activeBranchCount = branches.filter((b) => !b.isArchivedByPlan).length;
  const maxBranches =
    subscription.effectiveLimits.max_branches === -1
      ? '∞'
      : String(subscription.effectiveLimits.max_branches);

  const netProfit = monthReport.data?.summary.netProfit ?? 0;
  const isNegativeProfit = netProfit < 0;

  return (
    <div>
      {/* Dark barbershop hero */}
      <header
        style={{ paddingTop: 'var(--header-safe-pad, env(safe-area-inset-top, 0px))' }}
        className="bg-brand-900 text-white"
      >
        <div className="barber-stripe h-1" />
        <div className="mx-auto max-w-5xl px-4 pb-6 pt-4 lg:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-stone-400">{formatDateLongId()}</p>
              <h1 className="font-display truncate text-xl font-bold">{tenant.name}</h1>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {branches.length > 1 && (
                <select
                  value={isOwner ? (ownerScope === 'all' ? 'all' : activeBranchId) : activeBranchId}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (isOwner && val === 'all') {
                      setOwnerScope('all');
                    } else {
                      setOwnerScope('branch');
                      setActiveBranchId(val);
                    }
                  }}
                  aria-label="Pilih Cabang Aktif"
                  className="min-h-[44px] max-w-[155px] truncate rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-white focus:border-amber-400 focus:outline-none lg:hidden"
                >
                  {isOwner && (
                    <option value="all" className="text-ink">
                      Semua Cabang
                    </option>
                  )}
                  {branches.map((b) => (
                    <option key={b.id} value={b.id} className="text-ink">
                      {b.name}
                    </option>
                  ))}
                </select>
              )}
              <Link
                to="/more"
                aria-label="Menu & Pengaturan"
                className="flex h-11 w-11 items-center justify-center rounded-xl text-stone-300 hover:bg-white/10 hover:text-white"
              >
                <Settings className="h-5 w-5" />
              </Link>
            </div>
          </div>

          <div className="mt-5">
            <div className="flex items-center gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-400">
                Omzet Hari Ini
              </p>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-stone-300">
                {effectiveBranchId ? (selectedBranch?.name ?? 'Cabang Aktif') : 'Semua Cabang'}
              </span>
            </div>
            {todayReport.isLoading ? (
              <Skeleton className="mt-2 h-10 w-48 bg-white/10" />
            ) : todayReport.isError ? (
              <div className="mt-2 flex items-center gap-2">
                <p className="text-sm font-semibold text-red-300">Gagal memuat omzet hari ini</p>
                <button
                  type="button"
                  onClick={() => void todayReport.refetch()}
                  className="min-h-[36px] rounded-lg bg-white/10 px-2.5 text-xs font-semibold text-white hover:bg-white/20"
                >
                  Coba Lagi
                </button>
              </div>
            ) : (
              <p className="tabular-nums mt-1 text-4xl font-extrabold tracking-tight">
                {formatRupiah(todayReport.data?.summary.totalRevenue ?? 0)}
              </p>
            )}
            <p className="mt-1 text-xs text-stone-400">
              {todayReport.data?.summary.trxCount ?? 0} transaksi selesai hari ini · Paket{' '}
              {subscription.planName}
            </p>
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            {isOwner ? (
              <Link
                to="/reports"
                className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-brand-600 px-6 text-sm font-semibold text-white transition hover:bg-brand-700 active:scale-[0.98] sm:flex-none"
              >
                <BarChart3 className="h-4 w-4" />
                Lihat Laporan
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/pos')}
                className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-brand-600 px-6 text-sm font-semibold text-white transition hover:bg-brand-700 active:scale-[0.98] sm:flex-none"
              >
                <Plus className="h-4 w-4 stroke-[2.5]" />
                Transaksi Baru
              </button>
            )}
            <Link
              to="/shifts"
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-white/10 px-4 text-sm font-semibold text-stone-100 transition hover:bg-white/15"
            >
              <Clock className="h-4 w-4 text-amber-400" />
              Shift
            </Link>
          </div>
        </div>
      </header>

      {/* Mobile-First Body */}
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-4 lg:px-6">
        {/* 3 MiniStat Cards */}
        {monthReport.isLoading ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <Skeleton className="h-[82px] rounded-2xl" />
            <Skeleton className="h-[82px] rounded-2xl" />
            <Skeleton className="col-span-2 h-[82px] rounded-2xl sm:col-span-1" />
          </div>
        ) : monthReport.isError ? (
          <ErrorState
            compact
            error={monthReport.error}
            onRetry={() => void monthReport.refetch()}
            retrying={monthReport.isFetching}
          />
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <MiniStat
              label="Omzet Bulan Ini"
              value={formatRupiah(monthReport.data?.summary.totalRevenue ?? 0)}
              hint={`${monthReport.data?.summary.trxCount ?? 0} transaksi`}
            />
            <MiniStat
              label="Laba Bersih"
              value={formatRupiah(netProfit)}
              hint={`Biaya ${formatRupiah(monthReport.data?.summary.totalExpenses ?? 0)}`}
              className={
                isNegativeProfit
                  ? 'border-red-200 bg-red-50/60'
                  : 'border-emerald-200 bg-emerald-50/50'
              }
              valueClassName={isNegativeProfit ? 'text-danger' : 'text-emerald-700'}
            />
            <MiniStat
              label="Cabang Aktif"
              value={`${activeBranchCount} / ${maxBranches}`}
              hint={`Paket ${subscription.planName}`}
              className="col-span-2 sm:col-span-1"
            />
          </div>
        )}

        {/* Quick Operational Actions (2x2 on mobile, 4-col on desktop) */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Link
            to="/queue"
            className="flex items-center gap-3 rounded-2xl border border-stone-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(17,24,39,0.04)] transition hover:border-brand-400 active:scale-[0.98]"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-900 text-amber-400">
              <CalendarClock className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-brand-900">Antrean</p>
              <p className="truncate text-[11px] text-muted">Booking & TV</p>
            </div>
          </Link>

          <Link
            to="/expenses"
            className="flex items-center gap-3 rounded-2xl border border-stone-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(17,24,39,0.04)] transition hover:border-brand-400 active:scale-[0.98]"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
              <ReceiptText className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-brand-900">Pengeluaran</p>
              <p className="truncate text-[11px] text-muted">Catat biaya</p>
            </div>
          </Link>

          <Link
            to="/payroll"
            className="flex items-center gap-3 rounded-2xl border border-stone-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(17,24,39,0.04)] transition hover:border-brand-400 active:scale-[0.98]"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-900 text-amber-400">
              <Wallet className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-brand-900">Komisi Tim</p>
              <p className="truncate text-[11px] text-muted">Kasbon & gaji</p>
            </div>
          </Link>

          <Link
            to={isOwner ? '/branches' : '/inventory'}
            className="flex items-center gap-3 rounded-2xl border border-stone-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(17,24,39,0.04)] transition hover:border-brand-400 active:scale-[0.98]"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-brand-900">
              <Building2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-brand-900">
                {isOwner ? 'Cabang' : 'Stok'}
              </p>
              <p className="truncate text-[11px] text-muted">
                {isOwner ? 'Struk & QRIS' : 'Inventaris'}
              </p>
            </div>
          </Link>
        </div>

        {/* Branches + Booking Online & TV Quick Links */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-brand-900">
              Cabang & Booking Online
            </h2>
            {isOwner && (
              <Link
                to="/branches"
                className="inline-flex min-h-[36px] items-center gap-0.5 text-xs font-semibold text-brand-600 hover:text-brand-700"
              >
                Kelola
                <ChevronRight className="h-4 w-4" />
              </Link>
            )}
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {branches.map((branch) => (
              <Card key={branch.id} className="space-y-2.5 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-brand-900">{branch.name}</p>
                    <p className="text-[11px] text-muted">Kode {branch.code}</p>
                  </div>
                  <Badge tone={branch.isArchivedByPlan ? 'warning' : 'success'}>
                    {branch.isArchivedByPlan ? 'Read-Only' : 'Aktif'}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`/book/${branch.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand-50 px-3 text-xs font-semibold text-brand-700 ring-1 ring-brand-200 transition hover:bg-brand-100"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Booking Online
                  </a>
                  <a
                    href={`/tv/${branch.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 text-xs font-semibold text-ink transition hover:bg-stone-50"
                  >
                    <Tv className="h-3.5 w-3.5 text-brand-600" />
                    TV
                  </a>
                </div>
              </Card>
            ))}
          </div>
        </section>

        {/* Recent Transactions */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-brand-900">
              Transaksi Terakhir
            </h2>
            <Link
              to="/transactions"
              className="inline-flex min-h-[36px] items-center gap-0.5 text-xs font-semibold text-brand-600 hover:text-brand-700"
            >
              Semua
              <ChevronRight className="h-4 w-4" />
            </Link>
          </div>

          {recentTrxQuery.isLoading ? (
            <ListSkeleton rows={3} />
          ) : recentTrxQuery.isError ? (
            <ErrorState
              compact
              error={recentTrxQuery.error}
              onRetry={() => void recentTrxQuery.refetch()}
              retrying={recentTrxQuery.isFetching}
            />
          ) : recentTransactions.length === 0 ? (
            <EmptyState
              icon={<Receipt className="h-6 w-6" />}
              title="Belum ada transaksi"
              description={
                isOwner
                  ? 'Transaksi yang dicatat oleh kasir cabang akan tampil otomatis di sini.'
                  : 'Ketuk tombol Buka Kasir untuk mulai mencatat layanan atau produk.'
              }
              action={
                !isOwner ? (
                  <Button
                    size="sm"
                    leftIcon={<Plus className="h-4 w-4" />}
                    onClick={() => navigate('/pos')}
                  >
                    Buka Kasir
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
              {recentTransactions.map((trx) => {
                const statusInfo = trxStatus(trx.status);
                const pmInfo = paymentMethodLabel(trx.paymentMethod);
                return (
                  <Link
                    key={trx.id}
                    to={`/transactions?trxId=${trx.id}`}
                    className="flex min-h-[56px] items-center justify-between gap-3 px-4 py-3 transition hover:bg-stone-50"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-semibold text-brand-900">
                          {trx.customerName || 'Tamu'}
                        </p>
                        {trx.status === 'void' && (
                          <Badge tone={statusInfo.tone}>{statusInfo.label}</Badge>
                        )}
                      </div>
                      <p className="truncate text-xs text-muted">
                        {trx.barberName} · {pmInfo.label} · {formatTimeId(trx.createdAt)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p
                        className={`tabular-nums text-sm font-bold ${
                          trx.status === 'void' ? 'text-muted line-through' : 'text-brand-900'
                        }`}
                      >
                        {formatRupiah(trx.total)}
                      </p>
                      <p className="font-mono text-[10px] text-muted">{trx.trxNumber}</p>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
