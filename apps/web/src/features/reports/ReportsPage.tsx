import { EXPENSE_CATEGORY_LABELS, type ExpenseCategory, formatRupiah } from '@barbersuite/shared';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Building2, Download, Printer, TrendingDown, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FilterChips, PageActions, SectionTitle } from '@/components/ui/FilterChips';
import { Input } from '@/components/ui/Input';
import {
  AccessDeniedState,
  EmptyState,
  ErrorState,
  ListSkeleton,
  PlanGateCard,
  StatSkeleton,
} from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/apiClient';
import {
  formatDateId,
  getLocalDaysAgoIso,
  getLocalMonthStartIso,
  getLocalPrevMonthRange,
  getLocalTodayIso,
} from '@/lib/date';
import { paymentMethodLabel } from '@/lib/labels';
import { type MeResponse, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';

interface ReportSummaryRes {
  period: { from: string; to: string };
  summary: {
    totalRevenue: number;
    totalSubtotal: number;
    totalDiscount: number;
    totalCommission: number;
    totalExpenses: number;
    netProfit: number;
    trxCount: number;
    voidCount: number;
    averageTransaction: number;
  };
  byPaymentMethod: Array<{ method: string; trxCount: number; revenue: number }>;
  byBarber: Array<{
    barberId: string;
    barberName: string;
    trxCount: number;
    revenue: number;
    commission: number;
  }>;
  byItem: Array<{ name: string; itemType: string; qty: number; revenue: number }>;
  byExpenseCategory: Array<{ category: string; count: number; total: number }>;
  dailySeries: Array<{
    date: string;
    revenue: number;
    expenses: number;
    netProfit: number;
    trxCount: number;
  }>;
}

interface ConsolidatedRes {
  totals: {
    revenue: number;
    expenses: number;
    commission: number;
    netProfit: number;
    trxCount: number;
  };
  branches: Array<{
    branchId: string;
    branchCode: string;
    branchName: string;
    revenue: number;
    expenses: number;
    commission: number;
    netProfit: number;
    trxCount: number;
    averageTicket: number;
  }>;
}

type DatePreset = 'today' | '7d' | 'this_month' | 'prev_month' | 'custom';

const DATE_PRESETS: Array<{ value: DatePreset; label: string }> = [
  { value: 'today', label: 'Hari Ini' },
  { value: '7d', label: '7 Hari' },
  { value: 'this_month', label: 'Bulan Ini' },
  { value: 'prev_month', label: 'Bulan Lalu' },
  { value: 'custom', label: 'Kustom' },
];

function shortDayLabel(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}`;
  return isoDate;
}

export function ReportsPage({ me }: { me: MeResponse }) {
  const showToast = useUiStore((s) => s.showToast);
  const activeBranchId = useAuthStore((s) => s.session?.activeBranchId) ?? me.branches[0]?.id ?? '';
  const activeBranch = me.branches.find((b) => b.id === activeBranchId) ?? me.branches[0];

  const canConsolidated =
    me.user.baseRole === 'owner' && me.subscription.features.multi_branch_consolidation;

  const [preset, setPreset] = useState<DatePreset>('this_month');
  const [from, setFrom] = useState(() => getLocalMonthStartIso());
  const [to, setTo] = useState(() => getLocalTodayIso());
  const [scopeAll, setScopeAll] = useState(canConsolidated);

  function handlePresetChange(next: DatePreset) {
    setPreset(next);
    if (next === 'today') {
      const today = getLocalTodayIso();
      setFrom(today);
      setTo(today);
    } else if (next === '7d') {
      setFrom(getLocalDaysAgoIso(6));
      setTo(getLocalTodayIso());
    } else if (next === 'this_month') {
      setFrom(getLocalMonthStartIso());
      setTo(getLocalTodayIso());
    } else if (next === 'prev_month') {
      const prev = getLocalPrevMonthRange();
      setFrom(prev.from);
      setTo(prev.to);
    }
  }

  const summaryQuery = useQuery({
    queryKey: ['reports', 'summary', from, to, scopeAll ? 'all' : activeBranchId],
    queryFn: () => {
      const params = new URLSearchParams({ from, to });
      if (!scopeAll && activeBranchId) params.set('branchId', activeBranchId);
      return apiFetch<ReportSummaryRes>(`/api/v1/reports/summary?${params.toString()}`);
    },
  });

  const consolidatedQuery = useQuery({
    queryKey: ['reports', 'consolidated', from, to],
    queryFn: () =>
      apiFetch<ConsolidatedRes>(`/api/v1/reports/consolidated?from=${from}&to=${to}`),
    enabled: canConsolidated,
  });

  function exportCsv() {
    if (!summaryQuery.data) return;
    const rows = [
      ['Tanggal', 'Transaksi', 'Omzet (Rp)', 'Pengeluaran (Rp)', 'Laba Bersih (Rp)'],
      ...summaryQuery.data.dailySeries.map((d) => [
        d.date,
        String(d.trxCount),
        String(d.revenue),
        String(d.expenses),
        String(d.netProfit),
      ]),
    ];
    const csv = '\uFEFF' + rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `laporan-barbersuite-${from}-sd-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Laporan CSV berhasil diunduh.', 'success');
  }

  if (me.user.baseRole === 'cashier' || me.user.baseRole === 'barber') {
    return <AccessDeniedState />;
  }

  const data = summaryQuery.data;
  const s = data?.summary;
  const dailySeries = data?.dailySeries ?? [];
  const maxDailyValue = Math.max(
    1,
    ...dailySeries.flatMap((d) => [d.revenue, d.expenses]),
  );

  const totalPaymentRevenue = Math.max(
    1,
    (data?.byPaymentMethod ?? []).reduce((acc, item) => acc + item.revenue, 0),
  );
  const totalBarberRevenue = Math.max(
    1,
    (data?.byBarber ?? []).reduce((acc, item) => acc + item.revenue, 0),
  );
  const visibleItems = (data?.byItem ?? []).slice(0, 8);
  const totalItemRevenue = Math.max(
    1,
    visibleItems.reduce((acc, item) => acc + item.revenue, 0),
  );
  const totalExpenseAmount = Math.max(
    1,
    (data?.byExpenseCategory ?? []).reduce((acc, item) => acc + item.total, 0),
  );
  const totalConsolidatedRevenue = Math.max(
    1,
    (consolidatedQuery.data?.branches ?? []).reduce((acc, item) => acc + item.revenue, 0),
  );

  const isSummaryEmpty =
    Boolean(s) &&
    s!.trxCount === 0 &&
    s!.totalExpenses === 0 &&
    dailySeries.length === 0;

  return (
    <div className="space-y-5">
      {/* Print-only report title */}
      <div className="hidden border-b border-stone-300 pb-3 print:block">
        <h1 className="text-xl font-bold text-brand-900">
          Laporan Keuangan — {me.tenant.name}
        </h1>
        <p className="text-xs text-muted">
          Periode {formatDateId(from)} s/d {formatDateId(to)} •{' '}
          {scopeAll ? 'Konsolidasi Semua Cabang' : (activeBranch?.name ?? 'Cabang Aktif')}
        </p>
      </div>

      <PageActions
        className="print:hidden"
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              className="print:hidden"
              leftIcon={<Download className="h-4 w-4" />}
              disabled={!summaryQuery.data}
              onClick={exportCsv}
            >
              Export CSV
            </Button>
            <Button
              size="sm"
              variant="secondary"
              className="print:hidden"
              leftIcon={<Printer className="h-4 w-4" />}
              disabled={!summaryQuery.data}
              onClick={() => window.print()}
            >
              Print / PDF
            </Button>
          </>
        }
      >
        <p className="text-xs font-medium text-muted">
          Periode <strong className="text-ink">{formatDateId(from)}</strong> –{' '}
          <strong className="text-ink">{formatDateId(to)}</strong>
          {scopeAll ? ' • Semua Cabang' : activeBranch ? ` • ${activeBranch.name}` : ''}
        </p>
      </PageActions>

      {/* Date Range Presets & Custom Inputs */}
      <div className="space-y-3 print:hidden">
        <FilterChips
          options={DATE_PRESETS}
          value={preset}
          onChange={handlePresetChange}
          ariaLabel="Filter rentang waktu laporan"
        />

        <Card className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Input
            label="Dari Tanggal"
            type="date"
            value={from}
            max={to}
            onChange={(e) => {
              setFrom(e.target.value);
              setPreset('custom');
            }}
          />
          <Input
            label="Sampai Tanggal"
            type="date"
            value={to}
            min={from}
            onChange={(e) => {
              setTo(e.target.value);
              setPreset('custom');
            }}
          />
          {canConsolidated && (
            <div className="flex items-end">
              <label className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-xl border border-stone-300 bg-canvas px-3.5 py-2 text-sm font-semibold text-ink transition hover:border-brand-600">
                <input
                  type="checkbox"
                  checked={scopeAll}
                  onChange={(e) => setScopeAll(e.target.checked)}
                  className="h-4 w-4 rounded border-stone-300 text-brand-600 focus:ring-brand-600"
                />
                <span>Konsolidasi Semua Cabang</span>
              </label>
            </div>
          )}
        </Card>
      </div>

      {/* Summary Query States */}
      {summaryQuery.isLoading ? (
        <div className="space-y-4">
          <StatSkeleton count={4} />
          <ListSkeleton rows={5} />
        </div>
      ) : summaryQuery.isError ? (
        <ErrorState
          error={summaryQuery.error}
          onRetry={() => void summaryQuery.refetch()}
          retrying={summaryQuery.isFetching}
        />
      ) : s ? (
        <>
          {/* KPI Summary Cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="space-y-1">
              <span className="text-xs font-semibold uppercase text-muted">Total Omzet</span>
              <p className="text-2xl font-extrabold tabular-nums text-brand-900">
                {formatRupiah(s.totalRevenue)}
              </p>
              <p className="text-xs tabular-nums text-muted">
                {s.trxCount} transaksi • Rata-rata {formatRupiah(s.averageTransaction)}
              </p>
            </Card>

            <Card className="space-y-1">
              <span className="text-xs font-semibold uppercase text-muted">
                Pengeluaran Operasional
              </span>
              <p className="text-2xl font-extrabold tabular-nums text-danger">
                {formatRupiah(s.totalExpenses)}
              </p>
              <p className="text-xs tabular-nums text-muted">
                Komisi barber tercatat: {formatRupiah(s.totalCommission)}
              </p>
            </Card>

            <Card
              className={`space-y-1 ${
                s.netProfit >= 0
                  ? 'border-emerald-200 bg-emerald-50/40'
                  : 'border-red-200 bg-red-50/50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`text-xs font-semibold uppercase ${
                    s.netProfit >= 0 ? 'text-emerald-800' : 'text-red-800'
                  }`}
                >
                  Laba Bersih
                </span>
                {s.netProfit >= 0 ? (
                  <TrendingUp className="h-4 w-4 text-success" />
                ) : (
                  <TrendingDown className="h-4 w-4 text-danger" />
                )}
              </div>
              <p
                className={`text-2xl font-extrabold tabular-nums ${
                  s.netProfit >= 0 ? 'text-success' : 'text-danger'
                }`}
              >
                {formatRupiah(s.netProfit)}
              </p>
              <p className="text-xs tabular-nums text-muted">
                Diskon: {formatRupiah(s.totalDiscount)} • Void: {s.voidCount}
              </p>
            </Card>

            <Card className="space-y-2">
              <span className="text-xs font-semibold uppercase text-muted">Metode Pembayaran</span>
              {data.byPaymentMethod.length === 0 ? (
                <p className="pt-1 text-xs text-muted">Belum ada transaksi.</p>
              ) : (
                <div className="space-y-2 pt-0.5">
                  {data.byPaymentMethod.map((pm) => {
                    const pct = Math.min(100, Math.round((pm.revenue / totalPaymentRevenue) * 100));
                    const def = paymentMethodLabel(pm.method);
                    return (
                      <div key={pm.method} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-ink">
                            {def.label} <span className="text-muted">({pm.trxCount})</span>
                          </span>
                          <span className="font-semibold tabular-nums text-brand-900">
                            {formatRupiah(pm.revenue)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-100">
                          <div
                            className="h-full rounded-full bg-brand-600 transition-all"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          {isSummaryEmpty ? (
            <EmptyState
              icon={<BarChart3 className="h-6 w-6" />}
              title="Belum ada transaksi & pengeluaran"
              description="Data grafik harian dan rincian performa akan tampil setelah transaksi tercatat pada periode ini."
            />
          ) : (
            <>
              {/* Daily Revenue vs Expenses Bar Chart */}
              {dailySeries.length > 0 && (
                <Card className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-brand-900">
                        Grafik Harian: Omzet vs Pengeluaran
                      </h2>
                      <p className="text-xs text-muted">
                        Perbandingan kas masuk dan biaya operasional per tanggal ({dailySeries.length}{' '}
                        hari tercatat)
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-xs font-semibold">
                      <span className="inline-flex items-center gap-1.5 text-ink">
                        <span className="h-2.5 w-2.5 rounded-sm bg-brand-600" />
                        Omzet
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-ink">
                        <span className="h-2.5 w-2.5 rounded-sm bg-red-400" />
                        Pengeluaran
                      </span>
                    </div>
                  </div>

                  <div className="overflow-x-auto pb-1">
                    <div
                      className="flex min-h-[168px] items-end gap-2 border-b border-stone-200 px-1 pt-4"
                      style={{ minWidth: `${Math.max(dailySeries.length * 44, 280)}px` }}
                    >
                      {dailySeries.map((d) => {
                        const revPct = Math.round((d.revenue / maxDailyValue) * 100);
                        const expPct = Math.round((d.expenses / maxDailyValue) * 100);
                        return (
                          <div
                            key={d.date}
                            className="group flex min-w-[34px] flex-1 flex-col items-center gap-1.5"
                            title={`${formatDateId(d.date)} • Omzet ${formatRupiah(d.revenue)} (${d.trxCount} trx) • Pengeluaran ${formatRupiah(d.expenses)} • Laba ${formatRupiah(d.netProfit)}`}
                          >
                            <div className="flex h-32 w-full items-end justify-center gap-1">
                              <div
                                className="w-3 rounded-t-md bg-brand-600 transition-all group-hover:bg-brand-700"
                                style={{
                                  height: d.revenue > 0 ? `${Math.max(6, revPct)}%` : '2px',
                                  opacity: d.revenue > 0 ? 1 : 0.25,
                                }}
                              />
                              <div
                                className="w-3 rounded-t-md bg-red-400 transition-all group-hover:bg-red-500"
                                style={{
                                  height: d.expenses > 0 ? `${Math.max(6, expPct)}%` : '2px',
                                  opacity: d.expenses > 0 ? 1 : 0.25,
                                }}
                              />
                            </div>
                            <span className="pb-1.5 text-[10px] font-semibold tabular-nums text-muted">
                              {shortDayLabel(d.date)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </Card>
              )}

              {/* Breakdown Barber, Items & Expense Categories */}
              <div className="grid gap-4 lg:grid-cols-3">
                <Card className="space-y-3">
                  <h3 className="text-sm font-bold text-brand-900">Performa Barber</h3>
                  {data.byBarber.length === 0 ? (
                    <p className="text-xs text-muted">Belum ada transaksi barber pada periode ini.</p>
                  ) : (
                    <div className="space-y-3">
                      {data.byBarber.map((b) => {
                        const pct = Math.min(
                          100,
                          Math.round((b.revenue / totalBarberRevenue) * 100),
                        );
                        return (
                          <div key={b.barberId} className="space-y-1.5 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-ink">{b.barberName}</p>
                                <p className="text-[11px] tabular-nums text-muted">
                                  {b.trxCount} trx • Komisi {formatRupiah(b.commission)}
                                </p>
                              </div>
                              <div className="shrink-0 text-right tabular-nums">
                                <strong className="text-brand-900">{formatRupiah(b.revenue)}</strong>
                                <span className="ml-1 text-[11px] text-muted">({pct}%)</span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-100">
                              <div
                                className="h-full rounded-full bg-brand-700 transition-all"
                                style={{ width: `${Math.max(4, pct)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>

                <Card className="space-y-3">
                  <h3 className="text-sm font-bold text-brand-900">Layanan & Produk Terlaris</h3>
                  {visibleItems.length === 0 ? (
                    <p className="text-xs text-muted">Belum ada item terjual pada periode ini.</p>
                  ) : (
                    <div className="space-y-3">
                      {visibleItems.map((it) => {
                        const pct = Math.min(
                          100,
                          Math.round((it.revenue / totalItemRevenue) * 100),
                        );
                        return (
                          <div key={`${it.itemType}-${it.name}`} className="space-y-1.5 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-ink">{it.name}</p>
                                <p className="text-[11px] tabular-nums text-muted">
                                  {it.itemType === 'product' ? 'Produk' : 'Layanan'} • Terjual{' '}
                                  {it.qty}×
                                </p>
                              </div>
                              <div className="shrink-0 text-right tabular-nums">
                                <strong className="text-brand-900">{formatRupiah(it.revenue)}</strong>
                                <span className="ml-1 text-[11px] text-muted">({pct}%)</span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-100">
                              <div
                                className="h-full rounded-full bg-amber-500 transition-all"
                                style={{ width: `${Math.max(4, pct)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>

                <Card className="space-y-3">
                  <h3 className="text-sm font-bold text-brand-900">Kategori Pengeluaran</h3>
                  {data.byExpenseCategory.length === 0 ? (
                    <p className="text-xs text-muted">Belum ada pengeluaran pada periode ini.</p>
                  ) : (
                    <div className="space-y-3">
                      {data.byExpenseCategory.map((ec) => {
                        const pct = Math.min(
                          100,
                          Math.round((ec.total / totalExpenseAmount) * 100),
                        );
                        return (
                          <div key={ec.category} className="space-y-1.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-semibold text-ink">
                                {EXPENSE_CATEGORY_LABELS[ec.category as ExpenseCategory] ??
                                  ec.category}{' '}
                                <span className="font-normal text-muted">({ec.count})</span>
                              </span>
                              <div className="shrink-0 text-right tabular-nums">
                                <strong className="text-danger">{formatRupiah(ec.total)}</strong>
                                <span className="ml-1 text-[11px] text-muted">({pct}%)</span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-100">
                              <div
                                className="h-full rounded-full bg-red-500 transition-all"
                                style={{ width: `${Math.max(4, pct)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              </div>
            </>
          )}
        </>
      ) : null}

      {/* Multi-Branch Consolidation Leaderboard */}
      {me.user.baseRole === 'owner' && (
        <div className="space-y-2.5">
          <SectionTitle>Komparasi & Ranking Antar Cabang</SectionTitle>
          {!canConsolidated ? (
            <PlanGateCard
              title="Konsolidasi & Komparasi Multi-Cabang"
              planName="Bisnis"
              description="Pantau ranking omzet, biaya operasional, dan laba bersih seluruh cabang barbershop Anda secara berdampingan."
              benefits={[
                'Ranking performa omzet & laba bersih antar cabang otomatis',
                'Filter gabungan laporan seluruh cabang dalam 1 klik',
                'Metrik rata-rata nilai transaksi (average ticket) tiap cabang',
              ]}
              isOwner={me.user.baseRole === 'owner'}
              className="print:hidden"
            />
          ) : consolidatedQuery.isLoading ? (
            <ListSkeleton rows={3} />
          ) : consolidatedQuery.isError ? (
            <ErrorState
              compact
              error={consolidatedQuery.error}
              onRetry={() => void consolidatedQuery.refetch()}
              retrying={consolidatedQuery.isFetching}
            />
          ) : (consolidatedQuery.data?.branches.length ?? 0) === 0 ? (
            <EmptyState
              icon={<Building2 className="h-6 w-6" />}
              title="Belum ada data cabang"
              description="Data perbandingan performa antar cabang akan muncul setelah cabang aktif mencatat transaksi."
            />
          ) : (
            <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
              {consolidatedQuery.data!.branches.map((b, idx) => {
                const sharePct = Math.min(
                  100,
                  Math.round((b.revenue / totalConsolidatedRevenue) * 100),
                );
                return (
                  <div key={b.branchId} className="space-y-2 p-4">
                    <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                      <div className="flex items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-900 text-xs font-bold tabular-nums text-amber-400">
                          #{idx + 1}
                        </span>
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-sm font-bold text-brand-900">{b.branchName}</p>
                            <Badge tone="neutral">{b.branchCode}</Badge>
                          </div>
                          <p className="text-xs tabular-nums text-muted">
                            {b.trxCount} trx • Rata-rata {formatRupiah(b.averageTicket)} • Kontribusi{' '}
                            {sharePct}%
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                        <span>
                          Omzet: <strong className="text-brand-900">{formatRupiah(b.revenue)}</strong>
                        </span>
                        <span>
                          Biaya: <strong className="text-danger">{formatRupiah(b.expenses)}</strong>
                        </span>
                        <Badge tone={b.netProfit >= 0 ? 'success' : 'danger'}>
                          Laba: {formatRupiah(b.netProfit)}
                        </Badge>
                      </div>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-100">
                      <div
                        className="h-full rounded-full bg-brand-600 transition-all"
                        style={{ width: `${Math.max(b.revenue > 0 ? 4 : 0, sharePct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
