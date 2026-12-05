import { type CommissionType, formatRupiah } from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Crown, Pencil, Phone, Plus, Trash2, UserCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { PageActions, SectionTitle } from '@/components/ui/FilterChips';
import { Input } from '@/components/ui/Input';
import { BottomSheet } from '@/components/ui/Modal';
import { SearchInput } from '@/components/ui/SearchInput';
import { Select } from '@/components/ui/Select';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/StateViews';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import type { MeResponse } from '@/stores/authStore';
import { confirmDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';

interface BarberRow {
  id: string;
  homeBranchId: string;
  branchName: string;
  branchCode: string;
  name: string;
  phone: string | null;
  commissionType: CommissionType;
  commissionValue: number;
  baseSalary: number;
  isActive: boolean;
}

interface BarbersResponse {
  barbers: BarberRow[];
  quota: { activeCount: number; maxBarbers: number };
}

function formatCommission(type: CommissionType, value: number): string {
  if (type === 'percent') return `${value}% dari omzet`;
  if (type === 'fixed_per_trx') return `${formatRupiah(value)} / transaksi`;
  return `${formatRupiah(value)} / layanan`;
}

export function BarbersPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);

  const [search, setSearch] = useState('');

  // Create / Edit Barber Sheet state
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingBarber, setEditingBarber] = useState<BarberRow | null>(null);
  const [homeBranchId, setHomeBranchId] = useState(me.branches[0]?.id ?? '');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [commissionType, setCommissionType] = useState<CommissionType>('percent');
  const [commissionValue, setCommissionValue] = useState(40);
  const [baseSalary, setBaseSalary] = useState(1_500_000);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['barbers'],
    queryFn: () => apiFetch<BarbersResponse>('/api/v1/barbers'),
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        homeBranchId,
        name: name.trim(),
        phone: phone.trim() || null,
        commissionType,
        commissionValue,
        baseSalary,
      };
      if (editingBarber) {
        return apiFetch(`/api/v1/barbers/${editingBarber.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/api/v1/barbers', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      setSheetOpen(false);
      setEditingBarber(null);
      setName('');
      setPhone('');
      queryClient.invalidateQueries({ queryKey: ['barbers'] });
      showToast(
        editingBarber ? 'Data barber berhasil diperbarui.' : 'Barber baru berhasil ditambahkan.',
        'success',
      );
    },
    onError: (err) => {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Gagal menyimpan data barber.',
        'error',
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (barberId: string) => {
      setDeletingId(barberId);
      return apiFetch(`/api/v1/barbers/${barberId}`, { method: 'DELETE' });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['barbers'] });
      showToast('Barber dihapus.', 'info');
    },
    onError: (err) => {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Gagal menghapus barber.',
        'error',
      );
    },
    onSettled: () => {
      setDeletingId(null);
    },
  });

  function openCreateSheet() {
    setEditingBarber(null);
    setHomeBranchId(me.branches[0]?.id ?? '');
    setName('');
    setPhone('');
    setCommissionType('percent');
    setCommissionValue(40);
    setBaseSalary(1_500_000);
    setSheetOpen(true);
  }

  function openEditSheet(barber: BarberRow) {
    setEditingBarber(barber);
    setHomeBranchId(barber.homeBranchId);
    setName(barber.name);
    setPhone(barber.phone ?? '');
    setCommissionType(barber.commissionType);
    setCommissionValue(barber.commissionValue);
    setBaseSalary(barber.baseSalary);
    setSheetOpen(true);
  }

  async function handleDelete(barber: BarberRow) {
    const ok = await confirmDialog({
      title: 'Hapus Barber?',
      message: 'Barber ini akan dinonaktifkan dari kasir POS dan antrean booking.',
      details: [
        { label: 'Nama Barber', value: barber.name },
        { label: 'Cabang Asal', value: barber.branchName },
      ],
      confirmLabel: 'Ya, Hapus',
      tone: 'danger',
    });
    if (ok) deleteMutation.mutate(barber.id);
  }

  const canWrite = me.user.baseRole === 'owner' || me.user.baseRole === 'branch_manager';
  const isOwner = me.user.baseRole === 'owner';
  const quota = query.data?.quota;
  const isAtQuota =
    quota !== undefined && quota.maxBarbers !== -1 && quota.activeCount >= quota.maxBarbers;

  const allBarbers = query.data?.barbers ?? [];
  const filteredBarbers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allBarbers;
    return allBarbers.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.branchName.toLowerCase().includes(q) ||
        (b.phone ? b.phone.includes(q) : false),
    );
  }, [allBarbers, search]);

  return (
    <div className="space-y-5">
      <PageActions
        actions={
          <div className="flex items-center gap-2">
            {quota && (
              <Badge tone={isAtQuota ? 'warning' : 'brand'} className="tabular-nums">
                Kuota: {quota.activeCount} /{' '}
                {quota.maxBarbers === -1 ? 'Unlimited' : quota.maxBarbers}
              </Badge>
            )}
            {canWrite && (
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                disabled={isAtQuota}
                onClick={openCreateSheet}
              >
                + Tambah Barber
              </Button>
            )}
          </div>
        }
      >
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Cari nama barber, cabang, atau nomor WA…"
        />
      </PageActions>

      {/* Quota Limit Banner */}
      {canWrite && isAtQuota && quota && (
        <Card className="flex flex-col justify-between gap-3 border-amber-200 bg-amber-50/70 sm:flex-row sm:items-center">
          <div className="space-y-0.5">
            <p className="text-sm font-bold text-amber-950">
              Kuota barber paket {me.subscription.planName} penuh ({quota.activeCount}/
              {quota.maxBarbers})
            </p>
            <p className="text-xs text-amber-900/80">
              {isOwner
                ? 'Upgrade paket langganan untuk menambah lebih banyak capster/barber aktif.'
                : 'Hubungi Pemilik barbershop untuk upgrade kuota paket langganan.'}
            </p>
          </div>
          {isOwner && (
            <Link
              to="/billing"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-900 px-4 text-xs font-semibold text-amber-300 transition hover:bg-stone-800"
            >
              <Crown className="h-4 w-4" />
              Upgrade Paket
            </Link>
          )}
        </Card>
      )}

      <div className="space-y-2.5">
        <SectionTitle>Daftar Capster & Skema Komisi</SectionTitle>

        {query.isLoading ? (
          <ListSkeleton rows={4} />
        ) : query.isError ? (
          <ErrorState
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : allBarbers.length === 0 ? (
          <EmptyState
            icon={<UserCheck className="h-6 w-6" />}
            title="Belum ada barber terdaftar"
            description="Tambahkan capster/barber beserta skema bagi hasil komisinya agar transaksi POS dapat dihitung otomatis."
            action={
              canWrite && !isAtQuota ? (
                <Button
                  size="sm"
                  leftIcon={<Plus className="h-4 w-4" />}
                  onClick={openCreateSheet}
                >
                  + Tambah Barber Pertama
                </Button>
              ) : undefined
            }
          />
        ) : filteredBarbers.length === 0 ? (
          <EmptyState
            icon={<UserCheck className="h-6 w-6" />}
            title="Barber tidak ditemukan"
            description="Coba kata kunci pencarian lain."
          />
        ) : (
          <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
            {filteredBarbers.map((barber) => {
              const isDeleting = deleteMutation.isPending && deletingId === barber.id;
              return (
                <div
                  key={barber.id}
                  className="flex items-center justify-between gap-3 p-4"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-900 text-amber-400">
                      <UserCheck className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-bold text-brand-900">{barber.name}</p>
                        <Badge tone="neutral">{barber.branchName}</Badge>
                      </div>
                      <p className="mt-0.5 text-xs tabular-nums text-muted">
                        Komisi:{' '}
                        <strong className="text-ink">
                          {formatCommission(barber.commissionType, barber.commissionValue)}
                        </strong>{' '}
                        • Gapok: <strong className="text-ink">{formatRupiah(barber.baseSalary)}</strong>
                      </p>
                      {barber.phone && (
                        <p className="mt-0.5 inline-flex items-center gap-1 text-xs tabular-nums text-muted">
                          <Phone className="h-3 w-3" />
                          {barber.phone}
                        </p>
                      )}
                    </div>
                  </div>

                  {canWrite && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Edit barber ${barber.name}`}
                        onClick={() => openEditSheet(barber)}
                        className="flex h-11 w-11 items-center justify-center rounded-xl text-stone-600 transition hover:bg-stone-100 hover:text-brand-900"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Hapus barber ${barber.name}`}
                        disabled={isDeleting}
                        onClick={() => void handleDelete(barber)}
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

      {/* BottomSheet: Create / Edit Barber */}
      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={editingBarber ? 'Edit Barber / Capster' : 'Tambah Barber / Capster'}
        description="Atur cabang penempatan, nomor WhatsApp, skema komisi, dan gaji pokok."
        footer={
          <div className="flex gap-2">
            <Button
              variant="ghost"
              fullWidth
              onClick={() => setSheetOpen(false)}
              disabled={saveMutation.isPending}
            >
              Batal
            </Button>
            <Button
              fullWidth
              leftIcon={editingBarber ? undefined : <Plus className="h-4 w-4" />}
              disabled={name.trim().length < 2 || !homeBranchId}
              loading={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              {editingBarber ? 'Simpan Perubahan' : 'Simpan Barber'}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label="Nama Barber"
            placeholder="Mis. Bang Roni"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label="No. WhatsApp (Opsional)"
            type="tel"
            inputMode="tel"
            placeholder="0812xxxxxxxx"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <Select
            label="Cabang Asal"
            value={homeBranchId}
            onChange={(e) => setHomeBranchId(e.target.value)}
          >
            {me.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>

          <Select
            label="Skema Komisi"
            value={commissionType}
            onChange={(e) => {
              const next = e.target.value as CommissionType;
              setCommissionType(next);
              if (next === 'percent' && commissionValue > 100) setCommissionValue(40);
              if (next !== 'percent' && commissionValue <= 100) setCommissionValue(15_000);
            }}
          >
            <option value="percent">Persen (%) dari Omzet</option>
            <option value="fixed_per_trx">Nominal Tetap / Transaksi</option>
            <option value="fixed_per_item">Nominal Tetap / Layanan</option>
          </Select>

          <div className="grid gap-3 sm:grid-cols-2">
            <CurrencyInput
              label={commissionType === 'percent' ? 'Nilai Komisi (%)' : 'Nilai Komisi'}
              noPrefix={commissionType === 'percent'}
              suffix={commissionType === 'percent' ? '%' : undefined}
              max={commissionType === 'percent' ? 100 : undefined}
              value={commissionValue}
              onChange={setCommissionValue}
            />
            <CurrencyInput
              label="Gaji Pokok Bulanan"
              value={baseSalary}
              onChange={setBaseSalary}
            />
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
