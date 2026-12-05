import {
  type BillingCycle,
  type PlanCode,
  type PlanFeatures,
  type PlanLimits,
  formatRupiah,
} from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  FileText,
  MessageCircle,
  Minus,
  Plus,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CopyButton } from '@/components/ui/CopyButton';
import { PageActions, SectionTitle } from '@/components/ui/FilterChips';
import { BottomSheet } from '@/components/ui/Modal';
import {
  AccessDeniedState,
  EmptyState,
  ErrorState,
  ListSkeleton,
  StatSkeleton,
} from '@/components/ui/StateViews';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { formatDateId, formatDateTimeId } from '@/lib/date';
import { invoiceStatus, subscriptionStatus } from '@/lib/labels';
import type { MeResponse } from '@/stores/authStore';
import { confirmDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';

interface PlanRow {
  id: string;
  code: PlanCode;
  name: string;
  description: string;
  priceMonthly: number;
  priceYearly: number;
  addonBranchPriceMonthly: number;
  limits: PlanLimits;
  features: PlanFeatures;
}

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  invoiceType: string;
  billingCycle: BillingCycle;
  addonBranchesCount: number;
  amount: number;
  status: 'pending' | 'paid' | 'rejected' | 'expired';
  waSentAt: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  planCode: PlanCode;
  planName: string;
  whatsappUrl: string;
  whatsappConfirmUrl?: string;
}

interface BillingOverviewResponse {
  subscription: MeResponse['subscription'];
  billingConfig: {
    adminWhatsapp: string;
    bankAccounts: string[];
    trialDays: number;
    gracePeriodDays: number;
  };
  plans: PlanRow[];
  branches: Array<{ id: string; name: string; code: string; isArchivedByPlan: boolean }>;
  invoices: InvoiceRow[];
}

const PLAN_HIGHLIGHTS: Record<PlanCode, string[]> = {
  basic: [
    '1 Cabang, maks. 3 User & 5 Barber',
    'POS Multi-Device + Cetak Thermal 58mm/80mm',
    'Custom Branding Struk & QRIS Statis di POS',
    'Shift Kasir, Pengeluaran, Laba Bersih & Export PDF/CSV',
    'Import Migrasi Backup .bms & Backup Harian 7 hari',
  ],
  business: [
    'Hingga 5 Cabang (+ opsi add-on cabang), 25 User, 30 Barber',
    'Dashboard Konsolidasi & Override Harga per Cabang',
    'Payroll Barber Lengkap, Absensi Selfie+GPS & Portal Barber',
    'Inventory Stok Cabang, Split Payment & Mode Offline POS',
    'Layar Antrean TV & Online Booking via Link Web',
  ],
  enterprise: [
    'Unlimited Cabang, User & Barber',
    'Barber Roaming Lintas Cabang & Custom Role Granular',
    'Transfer Stok Antar Cabang & Bahan Habis Pakai (HPP)',
    'Stamp Loyalty & Membership Lintas Cabang',
    'Custom Domain Booking (White-Label) & Backup 90 hari',
  ],
};

export function BillingPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);

  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [addonBranches, setAddonBranches] = useState(0);
  const [creatingPlanCode, setCreatingPlanCode] = useState<PlanCode | null>(null);
  const [instructionInvoice, setInstructionInvoice] = useState<InvoiceRow | null>(null);

  const isOwner = me.user.baseRole === 'owner';

  const overviewQuery = useQuery({
    queryKey: ['billing', 'overview'],
    queryFn: () => apiFetch<BillingOverviewResponse>('/api/v1/billing/overview'),
    enabled: isOwner,
  });

  const createInvoiceMutation = useMutation({
    mutationFn: (payload: {
      planCode: PlanCode;
      billingCycle: BillingCycle;
      addonBranchesCount: number;
    }) => {
      setCreatingPlanCode(payload.planCode);
      return apiFetch<{ invoice: InvoiceRow }>('/api/v1/billing/invoices', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['billing', 'overview'] });
      setInstructionInvoice(data.invoice);
      showToast(`Invoice ${data.invoice.invoiceNumber} berhasil diterbitkan.`, 'success');
    },
    onError: (err) => {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Gagal membuat invoice.',
        'error',
      );
    },
    onSettled: () => {
      setCreatingPlanCode(null);
    },
  });

  const markWaMutation = useMutation({
    mutationFn: (invoiceId: string) =>
      apiFetch(`/api/v1/billing/invoices/${invoiceId}/mark-wa-sent`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['billing', 'overview'] });
    },
  });

  if (!isOwner) {
    return <AccessDeniedState />;
  }

  if (overviewQuery.isLoading) {
    return (
      <div className="space-y-5">
        <StatSkeleton count={2} className="sm:grid-cols-2" />
        <ListSkeleton rows={4} />
      </div>
    );
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <ErrorState
        error={overviewQuery.error}
        onRetry={() => void overviewQuery.refetch()}
        retrying={overviewQuery.isFetching}
      />
    );
  }

  const { subscription, billingConfig, plans, branches, invoices } = overviewQuery.data;
  const subBadge = subscriptionStatus(subscription.status);
  const archivedBranches = branches.filter((b) => b.isArchivedByPlan);
  const latestPendingInvoice = invoices.find((inv) => inv.status === 'pending') ?? null;

  function resolveWaUrl(inv: InvoiceRow): string {
    return inv.whatsappConfirmUrl ?? inv.whatsappUrl;
  }

  function handleOpenWhatsApp(inv: InvoiceRow) {
    markWaMutation.mutate(inv.id);
    window.open(resolveWaUrl(inv), '_blank', 'noopener,noreferrer');
  }

  async function handleSelectPlan(plan: PlanRow, addonCount: number, totalPrice: number) {
    const cycleText =
      billingCycle === 'yearly' ? 'Tahunan (Gratis 2 Bulan)' : 'Bulanan';
    const details: Array<{ label: string; value: string }> = [
      { label: 'Paket', value: plan.name },
      { label: 'Siklus Tagihan', value: cycleText },
    ];
    if (addonCount > 0) {
      details.push({ label: 'Add-on Cabang', value: `+${addonCount} Cabang` });
    }
    details.push({ label: 'Total Tagihan', value: formatRupiah(totalPrice) });

    const ok = await confirmDialog({
      title: `Terbitkan Invoice Paket ${plan.name}?`,
      message:
        'Setelah invoice dibuat, ikuti instruksi transfer manual dan konfirmasi 1-tap ke WhatsApp Admin.',
      details,
      confirmLabel: 'Buat Invoice',
    });

    if (ok) {
      createInvoiceMutation.mutate({
        planCode: plan.code,
        billingCycle,
        addonBranchesCount: addonCount,
      });
    }
  }

  return (
    <div className="space-y-6">
      <PageActions
        actions={
          <div
            role="tablist"
            aria-label="Siklus pembayaran"
            className="inline-flex rounded-xl border border-stone-200 bg-white p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={billingCycle === 'monthly'}
              onClick={() => setBillingCycle('monthly')}
              className={`min-h-[42px] rounded-lg px-3.5 text-xs font-semibold transition ${
                billingCycle === 'monthly'
                  ? 'bg-brand-900 text-white'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Bulanan
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={billingCycle === 'yearly'}
              onClick={() => setBillingCycle('yearly')}
              className={`min-h-[42px] rounded-lg px-3.5 text-xs font-semibold transition ${
                billingCycle === 'yearly'
                  ? 'bg-brand-900 text-white'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Tahunan (Hemat 2 Bln)
            </button>
          </div>
        }
      >
        <p className="text-xs font-medium text-muted">
          Aktivasi dan perpanjangan paket via transfer bank manual & verifikasi Super Admin.
        </p>
      </PageActions>

      {/* Pinned Pending Invoice Banner */}
      {latestPendingInvoice && (
        <Card className="flex flex-col justify-between gap-3 border-amber-300 bg-amber-50/80 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="warning">
                <Clock className="h-3 w-3" />
                Tagihan Menunggu Pembayaran
              </Badge>
              <span className="font-mono text-xs font-bold text-brand-900">
                {latestPendingInvoice.invoiceNumber}
              </span>
            </div>
            <p className="text-sm font-bold text-brand-900">
              Paket {latestPendingInvoice.planName} (
              {latestPendingInvoice.billingCycle === 'yearly' ? 'Tahunan' : 'Bulanan'}
              {latestPendingInvoice.addonBranchesCount > 0
                ? ` + ${latestPendingInvoice.addonBranchesCount} cabang`
                : ''}
              ) •{' '}
              <span className="tabular-nums">{formatRupiah(latestPendingInvoice.amount)}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setInstructionInvoice(latestPendingInvoice)}
            >
              Lihat Instruksi Bayar
            </Button>
            <Button
              size="sm"
              variant="success"
              leftIcon={<MessageCircle className="h-4 w-4" />}
              onClick={() => handleOpenWhatsApp(latestPendingInvoice)}
            >
              Konfirmasi WA
            </Button>
          </div>
        </Card>
      )}

      {/* Soft-Locked Branches Notice */}
      {archivedBranches.length > 0 && (
        <Card className="flex flex-col justify-between gap-3 border-red-200 bg-red-50/60 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
            <div className="space-y-0.5 text-xs">
              <p className="font-bold text-red-950">
                {archivedBranches.length} Cabang dalam Mode Read-Only (Melebihi Kuota Paket)
              </p>
              <p className="text-red-900/80">
                Cabang <strong>{archivedBranches.map((b) => b.name).join(', ')}</strong> dikunci
                sementara. Upgrade paket atau tambah add-on cabang untuk mengaktifkan kembali.
              </p>
            </div>
          </div>
          <Link
            to="/branches"
            className="inline-flex min-h-[42px] shrink-0 items-center justify-center rounded-xl border border-red-200 bg-white px-3.5 text-xs font-semibold text-red-900 hover:bg-red-50"
          >
            Lihat Cabang
          </Link>
        </Card>
      )}

      {/* Current Subscription + Bank Info */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase text-muted">
              Status Langganan Saat Ini
            </span>
            <Badge tone={subBadge.tone}>{subBadge.label}</Badge>
          </div>
          <p className="text-xl font-bold text-brand-900">
            Paket {subscription.planName}{' '}
            {subscription.addonBranchesCount > 0 && (
              <span className="text-sm font-semibold text-brand-600">
                (+{subscription.addonBranchesCount} Add-on Cabang)
              </span>
            )}
          </p>
          <p className="text-xs tabular-nums text-muted">
            {subscription.status === 'trial' && subscription.trialEndsAt
              ? `Masa Free Trial berakhir pada ${formatDateId(subscription.trialEndsAt)}`
              : subscription.currentPeriodEnd
                ? `Aktif hingga ${formatDateId(subscription.currentPeriodEnd)}`
                : 'Pilih paket di bawah untuk memulai aktivasi langganan.'}
          </p>
        </Card>

        <Card className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase text-muted">
            <CreditCard className="h-4 w-4 text-brand-600" />
            Rekening Tujuan Transfer Resmi
          </div>
          <div className="space-y-2">
            {billingConfig.bankAccounts.map((acc) => (
              <div
                key={acc}
                className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-canvas px-3 py-2 text-xs font-semibold text-brand-900"
              >
                <span className="min-w-0 flex-1 break-words">{acc}</span>
                <CopyButton
                  text={acc}
                  label="Salin"
                  successMessage="Nomor rekening disalin."
                />
              </div>
            ))}
          </div>
          <p className="text-[11px] text-muted">
            Transfer sesuai nominal invoice lalu kirim konfirmasi via WhatsApp Admin agar paket
            segera diaktifkan.
          </p>
        </Card>
      </div>

      {/* Plan Cards */}
      <div className="space-y-2.5">
        <SectionTitle>Pilihan Paket Langganan</SectionTitle>
        <div className="grid gap-4 lg:grid-cols-3">
          {plans.map((plan) => {
            const isBusiness = plan.code === 'business';
            const isCurrent =
              subscription.planCode === plan.code && subscription.status === 'active';
            const basePrice = billingCycle === 'yearly' ? plan.priceYearly : plan.priceMonthly;
            const addonCount =
              isBusiness && plan.addonBranchPriceMonthly > 0 ? addonBranches : 0;
            const addonPrice =
              addonCount * plan.addonBranchPriceMonthly * (billingCycle === 'yearly' ? 10 : 1);
            const totalPrice = basePrice + addonPrice;
            const isThisPlanLoading =
              createInvoiceMutation.isPending && creatingPlanCode === plan.code;

            return (
              <Card
                key={plan.id}
                className={`flex flex-col justify-between space-y-4 ${
                  isBusiness ? 'border-brand-500 ring-1 ring-brand-500/40' : ''
                }`}
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-bold text-brand-900">{plan.name}</h2>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isBusiness && <Badge tone="brand">POPULER</Badge>}
                      {isCurrent && <Badge tone="success">PAKET AKTIF</Badge>}
                    </div>
                  </div>
                  <p className="text-xs text-muted">{plan.description}</p>

                  <div className="border-y border-stone-100 py-3">
                    <p className="text-2xl font-extrabold tabular-nums text-brand-900">
                      {formatRupiah(totalPrice)}
                      <span className="text-xs font-normal text-muted">
                        /{billingCycle === 'yearly' ? 'tahun' : 'bulan'}
                      </span>
                    </p>
                    {addonCount > 0 && (
                      <p className="mt-0.5 text-[11px] tabular-nums text-brand-700">
                        Termasuk +{addonCount} add-on cabang ({formatRupiah(addonPrice)})
                      </p>
                    )}
                  </div>

                  {isBusiness && plan.addonBranchPriceMonthly > 0 && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-canvas px-3 py-2">
                      <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-ink">
                        <Building2 className="h-4 w-4 shrink-0 text-brand-600" />
                        <span className="leading-tight">
                          Add-on Cabang (+{formatRupiah(plan.addonBranchPriceMonthly)}/bln)
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          aria-label="Kurangi add-on cabang"
                          onClick={() => setAddonBranches((v) => Math.max(0, v - 1))}
                          className="flex h-10 w-10 items-center justify-center rounded-xl border border-stone-300 bg-white transition hover:bg-stone-50 active:scale-95"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <span className="w-6 text-center text-xs font-bold tabular-nums">
                          {addonBranches}
                        </span>
                        <button
                          type="button"
                          aria-label="Tambah add-on cabang"
                          onClick={() => setAddonBranches((v) => Math.min(20, v + 1))}
                          className="flex h-10 w-10 items-center justify-center rounded-xl border border-stone-300 bg-white transition hover:bg-stone-50 active:scale-95"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  <ul className="space-y-2 text-xs text-ink">
                    {PLAN_HIGHLIGHTS[plan.code].map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Button
                  fullWidth
                  variant={isBusiness ? 'primary' : 'secondary'}
                  loading={isThisPlanLoading}
                  disabled={createInvoiceMutation.isPending && !isThisPlanLoading}
                  onClick={() => void handleSelectPlan(plan, addonCount, totalPrice)}
                >
                  {isCurrent ? 'Buat Invoice Perpanjangan' : `Pilih Paket ${plan.name}`}
                </Button>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Invoice History */}
      <div className="space-y-2.5">
        <SectionTitle>Riwayat Invoice & Pembayaran</SectionTitle>

        {invoices.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-6 w-6" />}
            title="Belum ada riwayat invoice"
            description="Pilih salah satu paket di atas untuk menerbitkan invoice pembayaran langganan."
          />
        ) : (
          <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
            {invoices.map((inv) => {
              const st = invoiceStatus(inv.status);
              return (
                <div
                  key={inv.id}
                  className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-sm font-bold text-brand-900">
                        {inv.invoiceNumber}
                      </span>
                      <Badge tone={st.tone}>{st.label}</Badge>
                      {inv.waSentAt && inv.status === 'pending' && (
                        <Badge tone="brand">Sudah Chat WA</Badge>
                      )}
                    </div>
                    <p className="text-xs text-ink">
                      Paket <strong>{inv.planName}</strong> (
                      {inv.billingCycle === 'yearly' ? 'Tahunan' : 'Bulanan'}
                      {inv.addonBranchesCount > 0
                        ? ` + ${inv.addonBranchesCount} cabang`
                        : ''}
                      ) • <strong className="tabular-nums">{formatRupiah(inv.amount)}</strong>
                    </p>
                    <p className="text-[11px] tabular-nums text-muted">
                      Dibuat {formatDateTimeId(inv.createdAt)}
                    </p>
                    {inv.rejectionReason && (
                      <p className="text-xs font-medium text-danger">
                        Alasan ditolak: {inv.rejectionReason}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    {inv.status === 'pending' ? (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setInstructionInvoice(inv)}
                        >
                          Lihat Instruksi Bayar
                        </Button>
                        <Button
                          size="sm"
                          variant="success"
                          leftIcon={<MessageCircle className="h-4 w-4" />}
                          rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
                          onClick={() => handleOpenWhatsApp(inv)}
                        >
                          Konfirmasi WA
                        </Button>
                      </>
                    ) : inv.status === 'paid' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                        <CheckCircle2 className="h-4 w-4" />
                        Diverifikasi
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </Card>
        )}
      </div>

      {/* Guided Manual Payment Instructions BottomSheet */}
      <BottomSheet
        open={Boolean(instructionInvoice)}
        onClose={() => setInstructionInvoice(null)}
        title="Instruksi Pembayaran"
        description={
          instructionInvoice
            ? `Invoice ${instructionInvoice.invoiceNumber} • Paket ${instructionInvoice.planName}`
            : undefined
        }
        footer={
          instructionInvoice ? (
            <div className="space-y-2">
              <a
                href={resolveWaUrl(instructionInvoice)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => markWaMutation.mutate(instructionInvoice.id)}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-success px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-green-700 active:scale-[0.98]"
              >
                <MessageCircle className="h-4 w-4" />
                <span>Konfirmasi Pembayaran via WhatsApp Admin</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <Button variant="ghost" fullWidth onClick={() => setInstructionInvoice(null)}>
                Tutup
              </Button>
            </div>
          ) : undefined
        }
      >
        {instructionInvoice && (
          <div className="space-y-4">
            {/* 3 Guided Steps */}
            <ol className="space-y-2 rounded-2xl border border-stone-200 bg-stone-50 p-3.5 text-xs text-ink">
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-900 text-[11px] font-bold text-amber-300">
                  1
                </span>
                <span>
                  <strong>Transfer sesuai nominal</strong> ke salah satu rekening resmi di bawah.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-900 text-[11px] font-bold text-amber-300">
                  2
                </span>
                <span>
                  <strong>Salin & konfirmasi via WhatsApp Admin</strong> beserta bukti transfer.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-900 text-[11px] font-bold text-amber-300">
                  3
                </span>
                <span>
                  <strong>Paket diaktifkan Super Admin</strong> segera setelah pembayaran terverifikasi.
                </span>
              </li>
            </ol>

            {/* Invoice Number & Exact Transfer Amount */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2.5">
                <div>
                  <p className="text-[11px] font-semibold text-muted">Nomor Invoice</p>
                  <p className="font-mono text-sm font-bold text-brand-900">
                    {instructionInvoice.invoiceNumber}
                  </p>
                </div>
                <CopyButton
                  text={instructionInvoice.invoiceNumber}
                  label="Salin Invoice"
                  successMessage="Nomor invoice disalin."
                />
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50/50 px-3.5 py-3">
                <div>
                  <p className="text-[11px] font-semibold text-muted">Nominal Transfer</p>
                  <p className="text-lg font-extrabold tabular-nums text-brand-900">
                    {formatRupiah(instructionInvoice.amount)}
                  </p>
                </div>
                <CopyButton
                  text={String(instructionInvoice.amount)}
                  variant="solid"
                  label="Salin Nominal"
                  successMessage="Nominal angka transfer disalin."
                />
              </div>
            </div>

            {/* Official Bank Accounts */}
            <div className="space-y-2">
              <p className="text-xs font-bold text-brand-900">Rekening Bank Tujuan</p>
              {billingConfig.bankAccounts.map((acc) => (
                <div
                  key={acc}
                  className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-ink"
                >
                  <span className="min-w-0 flex-1 break-words">{acc}</span>
                  <CopyButton
                    text={acc}
                    label="Salin Rekening"
                    successMessage="Rekening tujuan disalin."
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
