import { buildWhatsAppUrl, formatRupiah } from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  Edit3,
  Gift,
  MessageCircle,
  Minus,
  Plus,
  Scissors,
  Trash2,
} from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { BottomSheet, Modal } from '@/components/ui/Modal';
import { Textarea } from '@/components/ui/Select';
import { EmptyState, ErrorState, ListSkeleton, StatSkeleton } from '@/components/ui/StateViews';
import {
  DEFAULT_LOYALTY_SETTINGS_CLIENT,
  type LoyaltySettings,
  buildCustomerFollowUpMessage,
  formatLoyaltyRewardLabel,
} from '@/features/customers/loyaltyHelpers';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { formatDateId, formatDateTimeId } from '@/lib/date';
import { paymentMethodLabel, trxStatus } from '@/lib/labels';
import { type MeResponse, useAuthStore } from '@/stores/authStore';
import { confirmDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';

interface CustomerDetailResponse {
  customer: {
    id: string;
    name: string;
    phone: string | null;
    notes: string | null;
    visitCount: number;
    totalSpent: number;
    stampBalance: number;
    totalRedeemedStamps: number;
    lastVisitAt: string | null;
  };
  favoriteService: { serviceName: string; count: number } | null;
  transactions: Array<{
    id: string;
    trxNumber: string;
    barberName: string;
    paymentMethod: string;
    total: number;
    status: string;
    createdAt: string;
    items: Array<{ id: string; itemName: string; qty: number; lineTotal: number }>;
  }>;
  loyaltySettings: LoyaltySettings;
}

export function CustomerDetailPage({ me }: { me: MeResponse }) {
  const { customerId = '' } = useParams<{ customerId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const activeBranchId = useAuthStore((s) => s.session?.activeBranchId) ?? me.branches[0]?.id ?? '';
  const isMgmt = me.user.baseRole === 'owner' || me.user.baseRole === 'branch_manager';

  const [notesDraft, setNotesDraft] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const [waOpen, setWaOpen] = useState(false);
  const [waIncludeLoyalty, setWaIncludeLoyalty] = useState(true);
  const [waMessage, setWaMessage] = useState('');

  const detailQuery = useQuery({
    queryKey: ['customers', 'detail', customerId],
    queryFn: () => apiFetch<CustomerDetailResponse>(`/api/v1/customers/${customerId}`),
    enabled: Boolean(customerId),
  });

  const customer = detailQuery.data?.customer;
  const favoriteService = detailQuery.data?.favoriteService ?? null;
  const history = detailQuery.data?.transactions ?? [];
  const loyalty = detailQuery.data?.loyaltySettings ?? DEFAULT_LOYALTY_SETTINGS_CLIENT;

  useEffect(() => {
    if (customer) {
      setNotesDraft(customer.notes ?? '');
    }
  }, [customer?.id, customer?.notes]);

  const updateMutation = useMutation({
    mutationFn: (payload: { name?: string; phone?: string | null; notes?: string | null }) =>
      apiFetch(`/api/v1/customers/${customerId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setEditOpen(false);
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      showToast('Data pelanggan diperbarui.', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal menyimpan perubahan.', 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/customers/${customerId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      showToast('Pelanggan berhasil dihapus.', 'success');
      navigate('/customers', { replace: true });
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal menghapus pelanggan.', 'error');
    },
  });

  const adjustStampMutation = useMutation({
    mutationFn: (delta: number) =>
      apiFetch(`/api/v1/customers/${customerId}/adjust-stamps`, {
        method: 'POST',
        body: JSON.stringify({ delta, branchId: activeBranchId || null }),
      }),
    onSuccess: (_res, delta) => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      showToast(`Stempel diperbarui (${delta > 0 ? `+${delta}` : delta}).`, 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal mengubah stempel.', 'error');
    },
  });

  const redeemStampMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/customers/${customerId}/redeem-stamps`, {
        method: 'POST',
        body: JSON.stringify({
          stampsToRedeem: loyalty.targetStamps,
          branchId: activeBranchId || null,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      showToast(`Berhasil menukar ${loyalty.targetStamps} stempel!`, 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal menukar stempel.', 'error');
    },
  });

  function openEdit() {
    if (!customer) return;
    setEditName(customer.name);
    setEditPhone(customer.phone ?? '');
    setEditNotes(customer.notes ?? '');
    setEditOpen(true);
  }

  async function handleDelete() {
    if (!customer) return;
    const ok = await confirmDialog({
      title: 'Hapus Pelanggan?',
      message: `Hapus data "${customer.name}"? Riwayat transaksi historis tetap terjaga di laporan.`,
      confirmLabel: 'Hapus',
      tone: 'danger',
    });
    if (!ok) return;
    deleteMutation.mutate();
  }

  async function handleRedeem() {
    if (!customer) return;
    const rewardLabel = formatLoyaltyRewardLabel(loyalty.rewardType, loyalty.rewardValue);
    const ok = await confirmDialog({
      title: 'Tukar Hadiah Stempel?',
      message: `Saldo stempel ${customer.name} akan dikurangi ${loyalty.targetStamps} poin untuk hadiah: ${rewardLabel}.`,
      details: [
        { label: 'Saldo Saat Ini', value: `${customer.stampBalance} stempel` },
        { label: 'Ditukar', value: `${loyalty.targetStamps} stempel` },
        { label: 'Hadiah', value: rewardLabel },
      ],
      confirmLabel: 'Tukar Hadiah',
      tone: 'brand',
    });
    if (!ok) return;
    redeemStampMutation.mutate();
  }

  function openFollowUpModal() {
    if (!customer) return;
    const defaultInclude = loyalty.enabled || (customer.stampBalance ?? 0) > 0;
    setWaIncludeLoyalty(defaultInclude);
    setWaMessage(
      buildCustomerFollowUpMessage({
        template: loyalty.followupTemplate,
        customerName: customer.name,
        lastVisitAt: customer.lastVisitAt,
        shopName: me.tenant.name,
        includeLoyalty: defaultInclude,
        stampBalance: customer.stampBalance ?? 0,
        loyalty,
      }),
    );
    setWaOpen(true);
  }

  function handleToggleWaLoyalty(checked: boolean) {
    setWaIncludeLoyalty(checked);
    if (!customer) return;
    setWaMessage(
      buildCustomerFollowUpMessage({
        template: loyalty.followupTemplate,
        customerName: customer.name,
        lastVisitAt: customer.lastVisitAt,
        shopName: me.tenant.name,
        includeLoyalty: checked,
        stampBalance: customer.stampBalance ?? 0,
        loyalty,
      }),
    );
  }

  function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (editName.trim().length < 2) {
      showToast('Nama pelanggan minimal 2 karakter.', 'error');
      return;
    }
    updateMutation.mutate({
      name: editName.trim(),
      phone: editPhone.trim() || null,
      notes: editNotes.trim() || null,
    });
  }

  const rewardLabel = formatLoyaltyRewardLabel(loyalty.rewardType, loyalty.rewardValue);
  const stamps = customer?.stampBalance ?? 0;
  const isReadyRedeem = loyalty.enabled && stamps >= loyalty.targetStamps;

  return (
    <div>
      <PageHeader
        title={customer ? customer.name : 'Detail Pelanggan'}
        subtitle={customer?.phone || 'Tanpa nomor WhatsApp'}
        backTo="/customers"
        rightSlot={
          customer && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={openEdit}
                aria-label="Edit pelanggan"
                className="flex h-11 w-11 items-center justify-center rounded-xl text-ink hover:bg-stone-200/60"
              >
                <Edit3 className="h-4 w-4" />
              </button>
              {isMgmt && (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  aria-label="Hapus pelanggan"
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-danger hover:bg-red-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          )
        }
      />

      <div className="mx-auto max-w-4xl space-y-4 px-4 py-4">
        {detailQuery.isLoading && (
          <div className="space-y-4">
            <StatSkeleton count={4} />
            <ListSkeleton rows={3} />
          </div>
        )}

        {detailQuery.isError && (
          <ErrorState
            error={detailQuery.error}
            onRetry={() => void detailQuery.refetch()}
            retrying={detailQuery.isFetching}
          />
        )}

        {!detailQuery.isLoading && !detailQuery.isError && customer && (
          <>
            {/* 4 Stat Cards (identik barber-suite-final) */}
            <div
              className={`grid grid-cols-2 gap-3 ${isMgmt ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}
            >
              <Card className="p-3.5">
                <p className="text-xs text-muted">Total Kunjungan</p>
                <p className="tabular-nums mt-1 text-2xl font-bold text-brand-900">
                  {customer.visitCount}
                </p>
              </Card>
              {isMgmt && (
                <Card className="p-3.5">
                  <p className="text-xs text-muted">Total Pengeluaran</p>
                  <p className="tabular-nums mt-1 text-lg font-bold text-brand-900">
                    {formatRupiah(customer.totalSpent)}
                  </p>
                </Card>
              )}
              <Card className="p-3.5">
                <p className="text-xs text-muted">Layanan Favorit</p>
                <p className="mt-1 truncate text-sm font-bold text-brand-900">
                  {favoriteService
                    ? `${favoriteService.serviceName} (${favoriteService.count}×)`
                    : '-'}
                </p>
              </Card>
              <Card className="p-3.5">
                <p className="text-xs text-muted">Terakhir Berkunjung</p>
                <p className="mt-1 text-sm font-bold text-brand-900">
                  {customer.lastVisitAt ? formatDateId(customer.lastVisitAt) : 'Belum pernah'}
                </p>
              </Card>
            </div>

            {customer.phone && (
              <Button
                variant="success"
                fullWidth
                size="lg"
                onClick={openFollowUpModal}
                leftIcon={<MessageCircle className="h-5 w-5" />}
              >
                Follow-up WhatsApp
              </Button>
            )}

            {/* Kartu Member / Stamp Loyalitas Visual Grid (identik barber-suite-final) */}
            {(loyalty.enabled || stamps > 0 || customer.totalRedeemedStamps > 0) && (
              <Card className="space-y-3 border-amber-200 bg-gradient-to-br from-amber-50/70 to-white">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-900 text-amber-400">
                      <Award className="h-4 w-4" />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-brand-900">
                        Kartu Member / Stamp Loyalitas
                      </h2>
                      <p className="text-[11px] text-muted">
                        Saldo: {stamps} / {loyalty.targetStamps} stempel · Total ditukar:{' '}
                        {customer.totalRedeemedStamps} · Hadiah: {rewardLabel}
                      </p>
                    </div>
                  </div>
                  {isReadyRedeem && <Badge tone="success">Siap Tukar Hadiah!</Badge>}
                </div>

                {/* Circular Stamp Grid */}
                <div className="flex flex-wrap gap-2">
                  {Array.from({ length: Math.max(1, loyalty.targetStamps) }).map((_, idx) => {
                    const filled = idx < stamps;
                    return (
                      <div
                        key={idx}
                        className={`flex h-10 w-10 items-center justify-center rounded-full border-2 text-xs font-bold transition ${
                          filled
                            ? 'border-brand-900 bg-brand-900 text-amber-400 shadow-sm'
                            : 'border-dashed border-stone-300 bg-white text-stone-400'
                        }`}
                      >
                        {filled ? <Scissors className="h-4 w-4" /> : idx + 1}
                      </div>
                    );
                  })}
                </div>

                {isReadyRedeem && (
                  <Button
                    variant="success"
                    size="sm"
                    fullWidth
                    loading={redeemStampMutation.isPending}
                    leftIcon={<Gift className="h-4 w-4" />}
                    onClick={() => void handleRedeem()}
                  >
                    Tukar {loyalty.targetStamps} Stempel ({rewardLabel})
                  </Button>
                )}

                {isMgmt && (
                  <div className="flex items-center justify-between border-t border-amber-100 pt-2.5 text-xs">
                    <span className="text-muted">Koreksi manual stempel</span>
                    <div className="flex gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={adjustStampMutation.isPending || stamps <= 0}
                        onClick={() => adjustStampMutation.mutate(-1)}
                        leftIcon={<Minus className="h-3.5 w-3.5" />}
                      >
                        1
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={adjustStampMutation.isPending}
                        onClick={() => adjustStampMutation.mutate(1)}
                        leftIcon={<Plus className="h-3.5 w-3.5" />}
                      >
                        1
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            )}

            {/* Catatan Khusus Pelanggan */}
            <Card className="space-y-3">
              <Textarea
                label="Catatan Khusus Pelanggan"
                placeholder="Mis. Suka fade tipis, nomor sisir 2, sensitif terhadap produk tertentu"
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                rows={3}
              />
              <div className="flex justify-end">
                <Button
                  size="sm"
                  loading={updateMutation.isPending}
                  onClick={() => updateMutation.mutate({ notes: notesDraft.trim() || null })}
                >
                  Simpan Catatan
                </Button>
              </div>
            </Card>

            {/* Riwayat Kunjungan */}
            <section className="space-y-2.5">
              <h2 className="text-sm font-bold uppercase tracking-wider text-brand-900">
                Riwayat Kunjungan
              </h2>
              {history.length === 0 ? (
                <EmptyState
                  icon={<Scissors className="h-6 w-6" />}
                  title="Belum ada kunjungan"
                  description="Pelanggan ini belum memiliki riwayat transaksi."
                />
              ) : (
                <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
                  {history.map((trx) => {
                    const st = trxStatus(trx.status);
                    const pm = paymentMethodLabel(trx.paymentMethod);
                    const itemSummary = trx.items.map((i) => `${i.itemName}${i.qty > 1 ? ` ×${i.qty}` : ''}`).join(', ');
                    return (
                      <div key={trx.id} className="flex items-start justify-between gap-3 px-4 py-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-bold text-brand-900">
                              {trx.trxNumber}
                            </span>
                            {trx.status !== 'completed' && (
                              <Badge tone={st.tone}>{st.label}</Badge>
                            )}
                          </div>
                          {itemSummary && (
                            <p className="truncate text-sm font-medium text-ink">{itemSummary}</p>
                          )}
                          <p className="text-xs text-muted">
                            {trx.barberName} · {pm.label} · {formatDateTimeId(trx.createdAt)}
                          </p>
                        </div>
                        <span className="tabular-nums shrink-0 text-sm font-bold text-brand-900">
                          {formatRupiah(trx.total)}
                        </span>
                      </div>
                    );
                  })}
                </Card>
              )}
            </section>
          </>
        )}
      </div>

      {/* Edit Pelanggan BottomSheet */}
      <BottomSheet open={editOpen} onClose={() => setEditOpen(false)} title="Edit Pelanggan">
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <Input
            label="Nama Pelanggan *"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            required
          />
          <Input
            label="Nomor WhatsApp"
            type="tel"
            inputMode="tel"
            value={editPhone}
            onChange={(e) => setEditPhone(e.target.value)}
          />
          <Textarea
            label="Catatan"
            value={editNotes}
            onChange={(e) => setEditNotes(e.target.value)}
            rows={3}
          />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => setEditOpen(false)}>
              Batal
            </Button>
            <Button type="submit" loading={updateMutation.isPending}>
              Simpan Perubahan
            </Button>
          </div>
        </form>
      </BottomSheet>

      {/* Follow-up WhatsApp Modal */}
      <Modal open={waOpen} onClose={() => setWaOpen(false)} title="Follow-up WhatsApp">
        {customer && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs">
              <span className="font-semibold text-amber-900">
                Poin Loyalitas: {stamps} / {loyalty.targetStamps}
              </span>
              <label className="flex cursor-pointer items-center gap-1.5 font-medium text-amber-950">
                <input
                  type="checkbox"
                  checked={waIncludeLoyalty}
                  onChange={(e) => handleToggleWaLoyalty(e.target.checked)}
                  className="h-4 w-4 rounded border-amber-400 text-brand-600"
                />
                <span>Sertakan info poin</span>
              </label>
            </div>
            <Textarea
              label="Pesan WhatsApp (dapat diedit)"
              value={waMessage}
              onChange={(e) => setWaMessage(e.target.value)}
              rows={5}
            />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => setWaOpen(false)}>
                Batal
              </Button>
              {customer.phone && (
                <a
                  href={buildWhatsAppUrl(customer.phone, waMessage)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setWaOpen(false)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-success px-4 text-sm font-semibold text-white transition hover:bg-green-700"
                >
                  <MessageCircle className="h-4 w-4" />
                  Kirim WhatsApp
                </a>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
