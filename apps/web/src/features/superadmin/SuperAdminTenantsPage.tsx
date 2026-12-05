import type { PlanCode, SubscriptionStatus } from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Eye, KeyRound, PauseCircle, Phone, PlayCircle } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { SearchInput } from '@/components/ui/SearchInput';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/StateViews';
import { TempPasswordDialog } from '@/components/ui/TempPasswordDialog';
import { ApiRequestError } from '@/lib/apiClient';
import { formatDateId } from '@/lib/date';
import { subscriptionStatus } from '@/lib/labels';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { useAuthStore } from '@/stores/authStore';
import { confirmDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';
import { superAdminFetch } from './superAdminApi';

interface TenantItem {
  id: string;
  name: string;
  slug: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string | null;
  isDemo: boolean;
  branchCount: number;
  archivedBranchCount: number;
  userCount: number;
  subscription: {
    planCode: PlanCode;
    planName: string;
    status: SubscriptionStatus;
    addonBranchesCount: number;
    currentPeriodEnd: string | null;
  };
}

const PLAN_LABELS: Record<PlanCode, string> = {
  basic: 'Basic',
  business: 'Bisnis',
  enterprise: 'Enterprise',
};

export function SuperAdminTenantsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setTokens = useAuthStore((s) => s.setTokens);
  const showToast = useUiStore((s) => s.showToast);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search.trim(), 300);
  const [tempPasswordModal, setTempPasswordModal] = useState<{
    ownerEmail: string;
    temporaryPassword: string;
    recipientName: string;
    phone: string | null;
  } | null>(null);

  const query = useQuery({
    queryKey: ['superadmin', 'tenants', debouncedSearch],
    queryFn: () =>
      superAdminFetch<{ tenants: TenantItem[] }>(
        `/api/v1/superadmin/tenants${
          debouncedSearch ? `?q=${encodeURIComponent(debouncedSearch)}` : ''
        }`,
      ),
  });

  const updateSubMutation = useMutation({
    mutationFn: ({
      tenantId,
      payload,
    }: {
      tenantId: string;
      payload: { planCode?: PlanCode; status?: SubscriptionStatus };
    }) =>
      superAdminFetch(`/api/v1/superadmin/tenants/${tenantId}/subscription`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['superadmin'] });
      showToast('Langganan tenant berhasil diperbarui (soft-lock kuota disesuaikan).', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal update tenant.', 'error');
    },
  });

  const impersonateMutation = useMutation({
    mutationFn: (tenantId: string) =>
      superAdminFetch<{
        accessToken: string;
        tenant: { name: string };
        defaultBranchId: string | null;
      }>(`/api/v1/superadmin/tenants/${tenantId}/impersonate`, { method: 'POST' }),
    onSuccess: (data) => {
      setTokens(data.accessToken, 'impersonation-readonly', data.defaultBranchId);
      showToast(`Masuk mode View as Tenant (Read-Only): ${data.tenant.name}`, 'info');
      navigate('/');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal impersonate.', 'error');
    },
  });

  const resetPwdMutation = useMutation({
    mutationFn: (tenant: TenantItem) =>
      superAdminFetch<{ ownerEmail: string; temporaryPassword: string }>(
        `/api/v1/superadmin/tenants/${tenant.id}/reset-owner-password`,
        { method: 'POST' },
      ),
    onSuccess: (data, tenant) => {
      setTempPasswordModal({
        ownerEmail: data.ownerEmail,
        temporaryPassword: data.temporaryPassword,
        recipientName: tenant.name,
        phone: tenant.ownerPhone,
      });
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal reset password.', 'error');
    },
  });

  async function handlePlanChange(t: TenantItem, nextPlan: PlanCode) {
    if (nextPlan === t.subscription.planCode) return;
    const ok = await confirmDialog({
      title: `Ganti Paket ke ${PLAN_LABELS[nextPlan]}?`,
      message:
        'Kuota cabang, user, dan barber akan disesuaikan secara otomatis. Jika jumlah saat ini melebihi kuota paket baru, cabang/fitur ekstra akan di-soft-lock (Read-Only) tanpa menghapus data.',
      details: [
        { label: 'Tenant', value: t.name },
        { label: 'Paket Lama', value: t.subscription.planName },
        { label: 'Paket Baru', value: PLAN_LABELS[nextPlan] },
      ],
      confirmLabel: 'Ya, Ganti Paket',
      tone: 'warning',
    });
    if (!ok) return;
    updateSubMutation.mutate({ tenantId: t.id, payload: { planCode: nextPlan } });
  }

  async function handleSuspendOrActivate(t: TenantItem) {
    if (t.subscription.status === 'suspended') {
      const ok = await confirmDialog({
        title: 'Aktifkan Kembali Tenant?',
        message: 'Akses operasional kasir & seluruh cabang aktif tenant ini akan dipulihkan.',
        details: [
          { label: 'Tenant', value: t.name },
          { label: 'Owner', value: `${t.ownerName} (${t.ownerEmail})` },
        ],
        confirmLabel: 'Ya, Aktifkan',
        tone: 'brand',
      });
      if (!ok) return;
      updateSubMutation.mutate({ tenantId: t.id, payload: { status: 'active' } });
      return;
    }

    const ok = await confirmDialog({
      title: 'Suspend Akun Tenant?',
      message:
        'Seluruh akses operasional tenant akan dikunci ke mode Read-Only hingga diaktifkan kembali.',
      details: [
        { label: 'Tenant', value: t.name },
        { label: 'Owner', value: `${t.ownerName} (${t.ownerEmail})` },
      ],
      confirmLabel: 'Suspend Tenant',
      tone: 'danger',
    });
    if (!ok) return;
    updateSubMutation.mutate({ tenantId: t.id, payload: { status: 'suspended' } });
  }

  async function handleImpersonate(t: TenantItem) {
    const ok = await confirmDialog({
      title: 'View as Tenant (Read-Only)?',
      message:
        'Anda akan masuk ke ruang kerja barbershop ini dalam mode Read-Only tanpa mengubah data transaksi. Anda dapat kembali kapan saja lewat tombol "Kembali ke Super Admin" di bagian atas layar.',
      details: [
        { label: 'Tenant', value: t.name },
        { label: 'Owner', value: `${t.ownerName} (${t.ownerEmail})` },
      ],
      confirmLabel: 'Masuk Read-Only',
      tone: 'brand',
    });
    if (!ok) return;
    impersonateMutation.mutate(t.id);
  }

  async function handleResetOwnerPassword(t: TenantItem) {
    const ok = await confirmDialog({
      title: 'Reset Password Owner?',
      message:
        'Password lama akan diganti dengan password sementara baru dan sesi login Owner akan dicabut.',
      details: [
        { label: 'Tenant', value: t.name },
        { label: 'Email Owner', value: t.ownerEmail },
      ],
      confirmLabel: 'Buat Password Sementara',
      tone: 'warning',
    });
    if (!ok) return;
    resetPwdMutation.mutate(t);
  }

  const busyTenantId =
    (updateSubMutation.isPending ? updateSubMutation.variables?.tenantId : null) ??
    (impersonateMutation.isPending ? impersonateMutation.variables : null) ??
    (resetPwdMutation.isPending ? resetPwdMutation.variables?.id : null) ??
    null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-brand-900">Manajemen Tenant SaaS</h1>
          <p className="text-sm text-muted">
            Kelola paket, suspend/aktivasi, reset password owner, dan View as Tenant (Read-Only).
          </p>
        </div>

        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Cari brand atau email owner..."
          ariaLabel="Cari brand atau email owner"
          className="w-full sm:w-80"
        />
      </div>

      {query.isLoading ? (
        <ListSkeleton rows={4} />
      ) : query.isError || !query.data ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : query.data.tenants.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-6 w-6" />}
          title="Tenant Tidak Ditemukan"
          description={
            debouncedSearch
              ? 'Tidak ada barbershop yang cocok dengan kata kunci pencarian Anda.'
              : 'Belum ada tenant terdaftar di platform.'
          }
        />
      ) : (
        <Card className="space-y-3">
          {query.data.tenants.map((t) => {
            const subBadge = subscriptionStatus(t.subscription.status);
            const isRowBusy = busyTenantId === t.id;
            const isUpdatingSub =
              updateSubMutation.isPending && updateSubMutation.variables?.tenantId === t.id;
            const isImpersonating =
              impersonateMutation.isPending && impersonateMutation.variables === t.id;
            const isResettingPwd =
              resetPwdMutation.isPending && resetPwdMutation.variables?.id === t.id;

            return (
              <div
                key={t.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-stone-200 bg-canvas/60 p-4 lg:flex-row lg:items-center"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-brand-900">{t.name}</span>
                    {t.isDemo && <Badge tone="warning">SANDBOX DEMO</Badge>}
                    <Badge tone={subBadge.tone}>{subBadge.label}</Badge>
                    <Badge tone="neutral">{t.subscription.planName}</Badge>
                    {t.subscription.addonBranchesCount > 0 && (
                      <Badge tone="brand">+{t.subscription.addonBranchesCount} Add-on Cabang</Badge>
                    )}
                  </div>

                  <p className="text-xs text-muted">
                    Owner: <strong className="text-ink">{t.ownerName}</strong> ({t.ownerEmail})
                    {t.ownerPhone ? (
                      <span className="inline-flex items-center gap-1">
                        {' '}
                        • <Phone className="inline h-3 w-3 text-brand-600" /> {t.ownerPhone}
                      </span>
                    ) : null}
                  </p>

                  <p className="text-[11px] text-muted">
                    {t.branchCount} cabang
                    {t.archivedBranchCount > 0 ? ` (${t.archivedBranchCount} soft-locked)` : ''} •{' '}
                    {t.userCount} user
                    {t.subscription.currentPeriodEnd
                      ? ` • Periode s/d ${formatDateId(t.subscription.currentPeriodEnd)}`
                      : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`Pilih paket langganan untuk ${t.name}`}
                    disabled={isRowBusy}
                    value={t.subscription.planCode}
                    onChange={(e) => void handlePlanChange(t, e.target.value as PlanCode)}
                    className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-ink focus:border-brand-600 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <option value="basic">Basic</option>
                    <option value="business">Bisnis</option>
                    <option value="enterprise">Enterprise</option>
                  </select>

                  {t.subscription.status === 'suspended' ? (
                    <Button
                      size="sm"
                      variant="success"
                      leftIcon={<PlayCircle className="h-3.5 w-3.5" />}
                      loading={isUpdatingSub}
                      disabled={isRowBusy}
                      onClick={() => void handleSuspendOrActivate(t)}
                    >
                      Aktifkan
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<PauseCircle className="h-3.5 w-3.5 text-danger" />}
                      loading={isUpdatingSub}
                      disabled={isRowBusy}
                      onClick={() => void handleSuspendOrActivate(t)}
                    >
                      Suspend
                    </Button>
                  )}

                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<Eye className="h-3.5 w-3.5" />}
                    loading={isImpersonating}
                    disabled={isRowBusy}
                    onClick={() => void handleImpersonate(t)}
                  >
                    View as Tenant
                  </Button>

                  <Button
                    size="sm"
                    variant="ghost"
                    leftIcon={<KeyRound className="h-3.5 w-3.5" />}
                    loading={isResettingPwd}
                    disabled={isRowBusy}
                    onClick={() => void handleResetOwnerPassword(t)}
                  >
                    Reset Pwd
                  </Button>
                </div>
              </div>
            );
          })}
        </Card>
      )}

      <TempPasswordDialog
        open={Boolean(tempPasswordModal)}
        onClose={() => setTempPasswordModal(null)}
        email={tempPasswordModal?.ownerEmail ?? ''}
        password={tempPasswordModal?.temporaryPassword ?? ''}
        recipientName={tempPasswordModal?.recipientName}
        phone={tempPasswordModal?.phone}
      />
    </div>
  );
}
