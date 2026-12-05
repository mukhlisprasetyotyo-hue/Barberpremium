import { formatRupiah } from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, CheckCircle2, Clock, CreditCard, TrendingUp } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState, ErrorState, ListSkeleton, StatSkeleton } from '@/components/ui/StateViews';
import { ApiRequestError } from '@/lib/apiClient';
import { formatDateTimeId } from '@/lib/date';
import { invoiceStatus } from '@/lib/labels';
import { confirmDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';
import { superAdminFetch } from './superAdminApi';

interface DashboardData {
  kpis: {
    totalTenants: number;
    trial: number;
    active: number;
    grace_period: number;
    suspended: number;
    pendingInvoicesCount: number;
    totalRevenueThisMonth: number;
    totalRevenueAllTime: number;
  };
  recentPendingInvoices: Array<{
    id: string;
    invoiceNumber: string;
    tenantName: string;
    ownerEmail: string;
    planName: string;
    billingCycle: string;
    addonBranchesCount: number;
    amount: number;
    waSentAt: string | null;
    createdAt: string;
  }>;
}

export function SuperAdminDashboardPage() {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);

  const dashQuery = useQuery({
    queryKey: ['superadmin', 'dashboard'],
    queryFn: () => superAdminFetch<DashboardData>('/api/v1/superadmin/dashboard'),
  });

  const approveMutation = useMutation({
    mutationFn: (invoiceId: string) =>
      superAdminFetch(`/api/v1/superadmin/invoices/${invoiceId}/approve`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['superadmin'] });
      showToast('Invoice disetujui & langganan tenant telah aktif!', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal approve invoice.', 'error');
    },
  });

  async function handleApprove(inv: DashboardData['recentPendingInvoices'][number]) {
    const cycleLabel = inv.billingCycle === 'yearly' ? 'Tahunan' : 'Bulanan';
    const ok = await confirmDialog({
      title: 'Approve & Aktifkan Langganan?',
      message:
        'Pastikan dana transfer telah masuk di mutasi rekening bank sebelum mengaktifkan langganan tenant.',
      details: [
        { label: 'No. Invoice', value: inv.invoiceNumber },
        { label: 'Tenant', value: `${inv.tenantName} (${inv.ownerEmail})` },
        {
          label: 'Paket',
          value: `${inv.planName} (${cycleLabel}${
            inv.addonBranchesCount > 0 ? ` +${inv.addonBranchesCount} cabang` : ''
          })`,
        },
        { label: 'Nominal', value: formatRupiah(inv.amount) },
      ],
      confirmLabel: 'Approve & Aktifkan',
      tone: 'brand',
    });
    if (!ok) return;
    approveMutation.mutate(inv.id);
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">
          Platform Control Center
        </p>
        <h1 className="font-display text-2xl font-bold text-brand-900">Ringkasan Bisnis SaaS</h1>
      </div>

      {dashQuery.isLoading ? (
        <div className="space-y-5">
          <StatSkeleton count={4} />
          <ListSkeleton rows={3} />
        </div>
      ) : dashQuery.isError || !dashQuery.data ? (
        <ErrorState
          error={dashQuery.error}
          onRetry={() => void dashQuery.refetch()}
          retrying={dashQuery.isFetching}
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Link
              to="/superadmin/tenants"
              className="group block rounded-2xl transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              <Card className="h-full space-y-1.5 transition group-hover:border-stone-300">
                <div className="flex items-center justify-between text-xs font-semibold text-muted">
                  <span>TOTAL TENANT</span>
                  <Building2 className="h-4 w-4 text-brand-600" />
                </div>
                <p className="font-bold tabular-nums text-2xl text-brand-900">
                  {dashQuery.data.kpis.totalTenants}
                </p>
                <p className="text-[11px] leading-relaxed text-muted">
                  Aktif {dashQuery.data.kpis.active} • Trial {dashQuery.data.kpis.trial} • Tenggang{' '}
                  {dashQuery.data.kpis.grace_period} • Suspended {dashQuery.data.kpis.suspended}
                </p>
              </Card>
            </Link>

            <Link
              to="/superadmin/invoices"
              className="group block rounded-2xl transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              <Card className="h-full space-y-1.5 transition group-hover:border-stone-300">
                <div className="flex items-center justify-between text-xs font-semibold text-muted">
                  <span>INVOICE PENDING</span>
                  <Clock className="h-4 w-4 text-warning" />
                </div>
                <p className="font-bold tabular-nums text-2xl text-warning">
                  {dashQuery.data.kpis.pendingInvoicesCount}
                </p>
                <p className="text-[11px] text-muted">Menunggu verifikasi mutasi bank →</p>
              </Card>
            </Link>

            <Link
              to="/superadmin/invoices"
              className="group block rounded-2xl transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              <Card className="h-full space-y-1.5 transition group-hover:border-stone-300">
                <div className="flex items-center justify-between text-xs font-semibold text-muted">
                  <span>OMZET BULAN INI</span>
                  <TrendingUp className="h-4 w-4 text-success" />
                </div>
                <p className="font-bold tabular-nums text-2xl text-brand-900">
                  {formatRupiah(dashQuery.data.kpis.totalRevenueThisMonth)}
                </p>
                <p className="text-[11px] text-muted">Dari invoice terverifikasi bulan ini</p>
              </Card>
            </Link>

            <Link
              to="/superadmin/invoices"
              className="group block rounded-2xl transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              <Card className="h-full space-y-1.5 transition group-hover:border-stone-300">
                <div className="flex items-center justify-between text-xs font-semibold text-muted">
                  <span>TOTAL REVENUE</span>
                  <CreditCard className="h-4 w-4 text-brand-600" />
                </div>
                <p className="font-bold tabular-nums text-2xl text-brand-900">
                  {formatRupiah(dashQuery.data.kpis.totalRevenueAllTime)}
                </p>
                <p className="text-[11px] text-muted">Akumulasi seluruh invoice lunas</p>
              </Card>
            </Link>
          </div>

          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-brand-900">
                Antrean Verifikasi Invoice Manual Terbaru
              </h2>
              <Link
                to="/superadmin/invoices"
                className="text-xs font-semibold text-brand-600 hover:underline"
              >
                Lihat Semua Invoice →
              </Link>
            </div>

            {dashQuery.data.recentPendingInvoices.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="h-6 w-6 text-success" />}
                title="Semua Invoice Terverifikasi"
                description="Tidak ada invoice yang menunggu verifikasi manual saat ini."
              />
            ) : (
              <div className="space-y-3">
                {dashQuery.data.recentPendingInvoices.map((inv) => {
                  const st = invoiceStatus('pending');
                  const approvingThis =
                    approveMutation.isPending && approveMutation.variables === inv.id;
                  const cycleLabel = inv.billingCycle === 'yearly' ? 'Tahunan' : 'Bulanan';

                  return (
                    <div
                      key={inv.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-stone-200 bg-canvas/60 p-4 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-brand-900">
                            {inv.invoiceNumber}
                          </span>
                          <Badge tone={st.tone}>{st.label}</Badge>
                          {inv.waSentAt && <Badge tone="brand">Sudah Chat WA</Badge>}
                        </div>
                        <p className="text-xs text-ink">
                          <strong>{inv.tenantName}</strong> ({inv.ownerEmail}) — Paket{' '}
                          <strong>{inv.planName}</strong> ({cycleLabel}
                          {inv.addonBranchesCount > 0
                            ? ` +${inv.addonBranchesCount} cabang`
                            : ''}) •{' '}
                          <strong className="tabular-nums text-brand-900">
                            {formatRupiah(inv.amount)}
                          </strong>
                        </p>
                        <p className="text-[11px] text-muted">
                          Dibuat {formatDateTimeId(inv.createdAt)}
                        </p>
                      </div>

                      <Button
                        size="sm"
                        variant="success"
                        leftIcon={<CheckCircle2 className="h-4 w-4" />}
                        loading={approvingThis}
                        disabled={approveMutation.isPending}
                        onClick={() => void handleApprove(inv)}
                      >
                        Approve & Aktifkan
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
