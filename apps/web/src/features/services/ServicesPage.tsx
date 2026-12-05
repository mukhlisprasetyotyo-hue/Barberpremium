import { formatRupiah } from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Pencil, Plus, Scissors, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { PageActions, SectionTitle } from '@/components/ui/FilterChips';
import { Input } from '@/components/ui/Input';
import { BottomSheet, Modal } from '@/components/ui/Modal';
import { SearchInput } from '@/components/ui/SearchInput';
import {
  EmptyState,
  ErrorState,
  ListSkeleton,
  PlanGateCard,
} from '@/components/ui/StateViews';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { type MeResponse, useAuthStore } from '@/stores/authStore';
import { confirmDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';

interface ServiceRow {
  id: string;
  name: string;
  defaultPrice: number;
  effectivePrice: number;
  durationMinutes: number | null;
  isActive: boolean;
  branchOverrides: Array<{ branchId: string; priceOverride: number; isActive: boolean }>;
}

export function ServicesPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const activeBranchId = useAuthStore((s) => s.session?.activeBranchId) ?? me.branches[0]?.id ?? '';
  const activeBranch = me.branches.find((b) => b.id === activeBranchId) ?? me.branches[0];

  const [search, setSearch] = useState('');

  // Add / Edit Service Sheet state
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingService, setEditingService] = useState<ServiceRow | null>(null);
  const [name, setName] = useState('');
  const [defaultPrice, setDefaultPrice] = useState(45_000);
  const [durationMinutes, setDurationMinutes] = useState(30);

  // Branch Override Price Sheet state
  const [overrideTarget, setOverrideTarget] = useState<ServiceRow | null>(null);
  const [overridePrice, setOverridePrice] = useState(0);
  const [planGateOpen, setPlanGateOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['services', activeBranchId],
    queryFn: () =>
      apiFetch<{ services: ServiceRow[] }>(`/api/v1/services?branchId=${activeBranchId}`),
  });

  const saveServiceMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim(),
        defaultPrice,
        durationMinutes: durationMinutes >= 5 ? durationMinutes : null,
      };
      if (editingService) {
        return apiFetch(`/api/v1/services/${editingService.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/api/v1/services', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      setSheetOpen(false);
      setEditingService(null);
      setName('');
      queryClient.invalidateQueries({ queryKey: ['services'] });
      showToast(
        editingService ? 'Layanan berhasil diperbarui.' : 'Layanan baru ditambahkan.',
        'success',
      );
    },
    onError: (err) => {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Gagal menyimpan layanan.',
        'error',
      );
    },
  });

  const overrideMutation = useMutation({
    mutationFn: ({ serviceId, priceOverride }: { serviceId: string; priceOverride: number }) =>
      apiFetch(`/api/v1/services/${serviceId}/branch-price`, {
        method: 'PUT',
        body: JSON.stringify({ branchId: activeBranchId, priceOverride, isActive: true }),
      }),
    onSuccess: () => {
      setOverrideTarget(null);
      queryClient.invalidateQueries({ queryKey: ['services'] });
      showToast('Harga khusus cabang berhasil disimpan.', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal override harga.', 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (serviceId: string) => {
      setDeletingId(serviceId);
      return apiFetch(`/api/v1/services/${serviceId}`, { method: 'DELETE' });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['services'] });
      showToast('Layanan dihapus.', 'info');
    },
    onError: (err) => {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Gagal menghapus layanan.',
        'error',
      );
    },
    onSettled: () => {
      setDeletingId(null);
    },
  });

  function openCreateSheet() {
    setEditingService(null);
    setName('');
    setDefaultPrice(45_000);
    setDurationMinutes(30);
    setSheetOpen(true);
  }

  function openEditSheet(svc: ServiceRow) {
    setEditingService(svc);
    setName(svc.name);
    setDefaultPrice(svc.defaultPrice);
    setDurationMinutes(svc.durationMinutes ?? 0);
    setSheetOpen(true);
  }

  async function handleDelete(svc: ServiceRow) {
    const ok = await confirmDialog({
      title: 'Hapus Layanan?',
      message: 'Layanan ini tidak akan lagi tampil pada kasir POS maupun halaman booking.',
      details: [
        { label: 'Layanan', value: svc.name },
        { label: 'Harga Default', value: formatRupiah(svc.defaultPrice) },
      ],
      confirmLabel: 'Ya, Hapus',
      tone: 'danger',
    });
    if (ok) deleteMutation.mutate(svc.id);
  }

  const canWrite = me.user.baseRole === 'owner' || me.user.baseRole === 'branch_manager';
  const canOverridePrice = me.subscription.features.branch_price_override;

  const allServices = query.data?.services ?? [];
  const filteredServices = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allServices;
    return allServices.filter((svc) => svc.name.toLowerCase().includes(q));
  }, [allServices, search]);

  return (
    <div className="space-y-5">
      <PageActions
        actions={
          canWrite ? (
            <Button
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={openCreateSheet}
            >
              + Tambah Layanan
            </Button>
          ) : undefined
        }
      >
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Cari layanan cukur / perawatan…"
        />
      </PageActions>

      <div className="space-y-2.5">
        <SectionTitle
          right={
            allServices.length > 0 ? (
              <span className="text-xs font-semibold tabular-nums text-muted">
                {filteredServices.length} Layanan
              </span>
            ) : undefined
          }
        >
          Katalog Jasa & Harga Cabang
        </SectionTitle>

        {query.isLoading ? (
          <ListSkeleton rows={4} />
        ) : query.isError ? (
          <ErrorState
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : allServices.length === 0 ? (
          <EmptyState
            icon={<Scissors className="h-6 w-6" />}
            title="Belum ada layanan terdaftar"
            description="Tambahkan menu jasa cukur, cuci rambut, atau perawatan untuk mulai melayani pelanggan di POS."
            action={
              canWrite ? (
                <Button
                  size="sm"
                  leftIcon={<Plus className="h-4 w-4" />}
                  onClick={openCreateSheet}
                >
                  + Tambah Layanan Pertama
                </Button>
              ) : undefined
            }
          />
        ) : filteredServices.length === 0 ? (
          <EmptyState
            icon={<Scissors className="h-6 w-6" />}
            title="Layanan tidak ditemukan"
            description="Tidak ada layanan yang cocok dengan kata kunci pencarian Anda."
          />
        ) : (
          <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
            {filteredServices.map((svc) => {
              const hasOverride = svc.effectivePrice !== svc.defaultPrice;
              const isDeleting = deleteMutation.isPending && deletingId === svc.id;
              return (
                <div
                  key={svc.id}
                  className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700">
                      <Scissors className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-brand-900">{svc.name}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                        <span className="font-bold tabular-nums text-ink">
                          {formatRupiah(svc.effectivePrice)}
                        </span>
                        {hasOverride && (
                          <Badge tone="brand">
                            Harga Cabang (Pusat: {formatRupiah(svc.defaultPrice)})
                          </Badge>
                        )}
                        {svc.durationMinutes && (
                          <span className="tabular-nums">• {svc.durationMinutes} menit</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {canWrite && (
                    <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={
                          !canOverridePrice ? <Lock className="h-3.5 w-3.5 text-amber-600" /> : undefined
                        }
                        onClick={() => {
                          if (!canOverridePrice) {
                            setPlanGateOpen(true);
                            return;
                          }
                          setOverrideTarget(svc);
                          setOverridePrice(svc.effectivePrice);
                        }}
                      >
                        Harga Cabang
                      </Button>
                      <button
                        type="button"
                        aria-label={`Edit layanan ${svc.name}`}
                        onClick={() => openEditSheet(svc)}
                        className="flex h-11 w-11 items-center justify-center rounded-xl text-stone-600 transition hover:bg-stone-100 hover:text-brand-900"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Hapus layanan ${svc.name}`}
                        disabled={isDeleting}
                        onClick={() => void handleDelete(svc)}
                        className="flex h-11 w-11 items-center justify-center rounded-xl text-danger transition hover:bg-red-50 disabled:opacity-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </Card>
        )}
      </div>

      {/* BottomSheet: Create / Edit Service */}
      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={editingService ? 'Edit Layanan' : 'Tambah Layanan Baru'}
        description="Atur nama layanan, harga standar pusat, dan estimasi durasi pengerjaan."
        footer={
          <div className="flex gap-2">
            <Button
              variant="ghost"
              fullWidth
              onClick={() => setSheetOpen(false)}
              disabled={saveServiceMutation.isPending}
            >
              Batal
            </Button>
            <Button
              fullWidth
              leftIcon={editingService ? undefined : <Plus className="h-4 w-4" />}
              disabled={name.trim().length < 2}
              loading={saveServiceMutation.isPending}
              onClick={() => saveServiceMutation.mutate()}
            >
              {editingService ? 'Simpan Perubahan' : 'Tambah Layanan'}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label="Nama Layanan"
            placeholder="Mis. Gentleman Cut + Wash"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <CurrencyInput
            label="Harga Default"
            value={defaultPrice}
            onChange={setDefaultPrice}
          />
          <CurrencyInput
            label="Durasi (menit)"
            noPrefix
            suffix="mnt"
            placeholder="30"
            max={480}
            value={durationMinutes}
            onChange={setDurationMinutes}
            hint="Minimal 5 menit untuk estimasi slot booking online (kosongkan/0 bila fleksibel)."
          />
        </div>
      </BottomSheet>

      {/* BottomSheet: Branch Price Override */}
      <BottomSheet
        open={Boolean(overrideTarget)}
        onClose={() => {
          if (!overrideMutation.isPending) setOverrideTarget(null);
        }}
        title={overrideTarget ? `Harga Cabang — ${overrideTarget.name}` : 'Harga Cabang'}
        description={`Berlaku khusus di ${activeBranch?.name ?? 'cabang aktif'}`}
        footer={
          overrideTarget ? (
            <div className="flex gap-2">
              <Button
                variant="ghost"
                fullWidth
                onClick={() => setOverrideTarget(null)}
                disabled={overrideMutation.isPending}
              >
                Batal
              </Button>
              <Button
                fullWidth
                loading={overrideMutation.isPending}
                onClick={() =>
                  overrideMutation.mutate({
                    serviceId: overrideTarget.id,
                    priceOverride: overridePrice,
                  })
                }
              >
                Simpan Harga Cabang
              </Button>
            </div>
          ) : undefined
        }
      >
        {overrideTarget && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs">
              <span className="text-muted">Harga Default Pusat</span>
              <div className="flex items-center gap-2">
                <strong className="tabular-nums text-ink">
                  {formatRupiah(overrideTarget.defaultPrice)}
                </strong>
                {overridePrice !== overrideTarget.defaultPrice && (
                  <button
                    type="button"
                    onClick={() => setOverridePrice(overrideTarget.defaultPrice)}
                    className="rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-brand-700 ring-1 ring-stone-200 hover:bg-stone-100"
                  >
                    Samakan Pusat
                  </button>
                )}
              </div>
            </div>

            <CurrencyInput
              label={`Harga Khusus di ${activeBranch?.name ?? 'Cabang Ini'}`}
              value={overridePrice}
              onChange={setOverridePrice}
            />
          </div>
        )}
      </BottomSheet>

      {/* Modal: Plan Gate Info for Basic Plan */}
      <Modal
        open={planGateOpen}
        onClose={() => setPlanGateOpen(false)}
        title="Fitur Paket Bisnis"
      >
        <PlanGateCard
          title="Override Harga Layanan per Cabang"
          planName="Bisnis"
          description="Bedakan tarif layanan antar cabang (mis. cabang Mall vs cabang Ruko) tanpa menduplikasi katalog layanan."
          benefits={[
            'Harga khusus per cabang otomatis aktif di POS & Booking Online',
            'Katalog layanan tetap terpusat dan rapi',
            'Termasuk Dashboard Konsolidasi Multi-Cabang',
          ]}
          isOwner={me.user.baseRole === 'owner'}
          className="!border-0 !p-0 !shadow-none"
        />
      </Modal>
    </div>
  );
}
