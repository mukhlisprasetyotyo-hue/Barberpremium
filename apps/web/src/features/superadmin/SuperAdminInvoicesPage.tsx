import { formatRupiah } from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CreditCard, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { type ChipOption, FilterChips } from '@/components/ui/FilterChips';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/StateViews';
import { ApiRequestError } from '@/lib/apiClient';
import { formatDateTimeId } from '@/lib/date';
import { invoiceStatus } from '@/lib/labels';
import { confirmDialog, promptDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';
import { superAdminFetch } from './superAdminApi';

type InvoiceFilterValue = 'pending' | 'paid' | 'rejected' | 'expired' | '';

interface SuperAdminInvoice {
  id: string;
  invoiceNumber: string;
  tenantName: string;
  ownerEmail: string;
  planName: string;
  billingCycle: string;
  addonBranchesCount: number;
  amount: number;
  status: 'pending' | 'paid' | 'rejected' | 'expired';
  waSentAt: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
}

const FILTER_OPTIONS: Array<ChipOption<InvoiceFilterValue>> = [
  { value: 'pending', label: 'Menunggu' },
  { value: 'paid', label: 'Lunas' },
  { value: 'rejected', label: 'Ditolak' },
  { value: 'expired', label: 'Kedaluwarsa' },
  { value: '', label: 'Semua' },
];

export function SuperAdminInvoicesPage() {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const [statusFilter, setStatusFilter] = useState<InvoiceFilterValue>('pending');

  const query = useQuery({
    queryKey: ['superadmin', 'invoices', statusFilter],
    queryFn: () =>
      superAdminFetch<{ invoices: SuperAdminInvoice[] }>(
        `/api/v1/superadmin/invoices${statusFilter ? `?status=${statusFilter}` : ''}`,
      ),
  });

  const approveMutation = useMutation({
    mutationFn: (invoiceId: string) =>
      superAdminFetch(`/api/v1/superadmin/invoices/${invoiceId}/approve`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['superadmin'] });
      showToast('Invoice disetujui dan langganan diaktifkan.', 'success');
    },
    onError: (err) => {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Gagal menyetujui invoice.',
        'error',
      );
    },
  });

  const rejectMutation = useMutation({
    mutationFn: ({ invoiceId, reason }: { invoiceId: string; reason: string }) =>
      superAdminFetch(`/api/v1/superadmin/invoices/${invoiceId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['superadmin'] });
      showToast('Invoice ditolak.', 'info');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal menolak invoice.', 'error');
    },
  });

  async function handleApprove(inv: SuperAdminInvoice) {
    const cycleLabel = inv.billingCycle === 'yearly' ? 'Tahunan' : 'Bulanan';
    const ok = await confirmDialog({
      title: 'Setujui Invoice Ini?',
      message:
        'Pastikan dana transfer telah terkonfirmasi di mutasi rekening sebelum menyetujui invoice.',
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
      confirmLabel: 'Ya, Approve Invoice',
      tone: 'brand',
    });
    if (!ok) return;
    approveMutation.mutate(inv.id);
  }

  async function handleReject(inv: SuperAdminInvoice) {
    const reason = await promptDialog({
      title: 'Tolak Invoice?',
      message: `Invoice ${inv.invoiceNumber} — ${inv.tenantName}`,
      label: 'Alasan penolakan',
      minLength: 3,
      presets: [
        'Bukti transfer belum diterima',
        'Nominal transfer tidak sesuai',
        'Rekening pengirim belum terverifikasi',
      ],
      confirmLabel: 'Tolak Invoice',
      tone: 'danger',
    });
    if (!reason) return;
    rejectMutation.mutate({ invoiceId: inv.id, reason });
  }

  const busyInvoiceId =
    (approveMutation.isPending ? approveMutation.variables : null) ??
    (rejectMutation.isPending ? rejectMutation.variables?.invoiceId : null) ??
    null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-brand-900">Verifikasi Invoice SaaS</h1>
        <p className="text-sm text-muted">
          Cocokkan mutasi rekening lalu ketuk Approve untuk mengaktifkan langganan otomatis.
        </p>
      </div>

      <FilterChips
        ariaLabel="Filter status invoice"
        options={FILTER_OPTIONS}
        value={statusFilter}
        onChange={setStatusFilter}
      />

      {query.isLoading ? (
        <ListSkeleton rows={4} />
      ) : query.isError || !query.data ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : query.data.invoices.length === 0 ? (
        <EmptyState
          icon={<CreditCard className="h-6 w-6" />}
          title="Tidak Ada Invoice"
          description="Belum ada invoice langganan untuk filter status yang dipilih."
        />
      ) : (
        <Card className="space-y-3">
          {query.data.invoices.map((inv) => {
            const st = invoiceStatus(inv.status);
            const cycleLabel = inv.billingCycle === 'yearly' ? 'Tahunan' : 'Bulanan';
            const approvingThis =
              approveMutation.isPending && approveMutation.variables === inv.id;
            const rejectingThis =
              rejectMutation.isPending && rejectMutation.variables?.invoiceId === inv.id;
            const anyBusy = busyInvoiceId !== null;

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
                    {inv.waSentAt && <Badge tone="brand">WA Terkirim</Badge>}
                  </div>

                  <p className="text-xs text-ink">
                    <strong>{inv.tenantName}</strong> ({inv.ownerEmail}) • Paket{' '}
                    <strong>{inv.planName}</strong> ({cycleLabel}
                    {inv.addonBranchesCount > 0 ? ` +${inv.addonBranchesCount} cabang` : ''}) •{' '}
                    <strong className="tabular-nums text-brand-900">
                      {formatRupiah(inv.amount)}
                    </strong>
                  </p>

                  <p className="text-[11px] text-muted">
                    Dibuat {formatDateTimeId(inv.createdAt)}
                    {inv.verifiedAt ? ` • Diverifikasi ${formatDateTimeId(inv.verifiedAt)}` : ''}
                  </p>

                  {inv.rejectionReason && (
                    <p className="text-xs font-medium text-danger">Alasan: {inv.rejectionReason}</p>
                  )}
                </div>

                {inv.status === 'pending' && (
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      size="sm"
                      variant="success"
                      leftIcon={<CheckCircle2 className="h-4 w-4" />}
                      loading={approvingThis}
                      disabled={anyBusy}
                      onClick={() => void handleApprove(inv)}
                    >
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<XCircle className="h-4 w-4 text-danger" />}
                      loading={rejectingThis}
                      disabled={anyBusy}
                      onClick={() => void handleReject(inv)}
                    >
                      Tolak
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}
