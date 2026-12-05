import { type PermissionKey, ROLE_PERMISSIONS, formatRupiah } from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  CheckCircle2,
  ExternalLink,
  FlaskConical,
  Globe,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CopyButton } from '@/components/ui/CopyButton';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { FilterChips, PageActions, SectionTitle } from '@/components/ui/FilterChips';
import { Input } from '@/components/ui/Input';
import { BottomSheet } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import {
  describeError,
  EmptyState,
  ErrorState,
  ListSkeleton,
  PlanGateCard,
} from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/apiClient';
import { formatDateId, getLocalTodayIso } from '@/lib/date';
import type { MeResponse } from '@/stores/authStore';
import { confirmDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';

type EnterpriseTab = 'transfers' | 'roaming' | 'consumables' | 'roles' | 'domain';

const TAB_OPTIONS: Array<{ value: EnterpriseTab; label: string }> = [
  { value: 'transfers', label: 'Transfer Stok' },
  { value: 'roaming', label: 'Barber Roaming' },
  { value: 'consumables', label: 'Bahan / HPP' },
  { value: 'roles', label: 'Custom Role' },
  { value: 'domain', label: 'Custom Domain' },
];

const PERMISSION_LABELS: Record<PermissionKey, string> = {
  'billing.manage': 'Kelola Paket & Tagihan Langganan',
  'branches.read': 'Lihat Daftar Cabang',
  'branches.write': 'Ubah Pengaturan & Branding Cabang',
  'users.read': 'Lihat Daftar Staf & Akses',
  'users.write': 'Tambah, Nonaktifkan & Reset Password Staf',
  'services.read': 'Lihat Katalog Layanan',
  'services.write': 'Kelola Layanan & Override Harga Cabang',
  'products.read': 'Lihat Produk & Kartu Stok',
  'products.write': 'Tambah & Edit Master Produk',
  'inventory.manage': 'Restock, Stok Opname & Transfer Stok',
  'barbers.read': 'Lihat Daftar Barber',
  'barbers.write': 'Kelola Barber & Penugasan Roaming',
  'barbers.payroll': 'Kelola Kasbon & Tutup Slip Gaji Barber',
  'customers.read': 'Lihat Database Pelanggan',
  'customers.write': 'Tambah & Ubah Data Pelanggan',
  'pos.operate': 'Operasikan Kasir POS & Pembayaran',
  'pos.void': 'Batalkan (Void) Transaksi Langsung',
  'shifts.operate': 'Buka & Tutup Shift Kasir',
  'expenses.read': 'Lihat Catatan Pengeluaran',
  'expenses.write': 'Catat & Hapus Pengeluaran Operasional',
  'reports.branch': 'Lihat Laporan Keuangan Cabang',
  'reports.consolidated': 'Lihat Laporan Konsolidasi Multi-Cabang',
  'approvals.review': 'Setujui / Tolak Pengajuan Approval',
  'audit.read': 'Lihat Audit Log Sensitif',
  'barber_portal.self': 'Akses Portal Mandiri Barber',
};

function permissionLabel(perm: string): string {
  return PERMISSION_LABELS[perm as PermissionKey] ?? perm;
}

interface TransferRow {
  id: string;
  transferNumber: string;
  fromBranchName: string;
  toBranchName: string;
  status: string;
  items: Array<{ productName: string; qtySent: number }>;
}

interface RoamingRow {
  id: string;
  barberName: string;
  branchName: string;
  validFrom: string;
  validTo: string;
}

interface ConsumableRow {
  id: string;
  serviceName: string;
  productName: string;
  productUnit: string;
  qtyPerService: number;
  estimatedHpp: number;
}

interface CustomRoleRow {
  id: string;
  name: string;
  permissionsJson: string[];
}

interface BranchDomainRow {
  id: string;
  name: string;
  slug: string;
  customDomain: string | null;
}

export function EnterprisePage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const [tab, setTab] = useState<EnterpriseTab>('transfers');

  const isEnterprise = me.subscription.features.stock_transfer;

  // Sheet open states
  const [transferSheetOpen, setTransferSheetOpen] = useState(false);
  const [roamingSheetOpen, setRoamingSheetOpen] = useState(false);
  const [consumableSheetOpen, setConsumableSheetOpen] = useState(false);
  const [roleSheetOpen, setRoleSheetOpen] = useState(false);

  // Per-row loading IDs
  const [receivingTransferId, setReceivingTransferId] = useState<string | null>(null);
  const [deletingRoamingId, setDeletingRoamingId] = useState<string | null>(null);
  const [deletingConsumableId, setDeletingConsumableId] = useState<string | null>(null);
  const [deletingRoleId, setDeletingRoleId] = useState<string | null>(null);

  // Transfer form state
  const [tfFrom, setTfFrom] = useState<string>('');
  const [tfTo, setTfTo] = useState<string>(me.branches[0]?.id ?? '');
  const [tfProductId, setTfProductId] = useState('');
  const [tfQty, setTfQty] = useState(5);
  const [tfNotes, setTfNotes] = useState('');

  // Roaming form state
  const [roamBarberId, setRoamBarberId] = useState('');
  const [roamBranchId, setRoamBranchId] = useState(
    me.branches[1]?.id ?? me.branches[0]?.id ?? '',
  );
  const [roamFrom, setRoamFrom] = useState(() => getLocalTodayIso());
  const [roamTo, setRoamTo] = useState(() => getLocalTodayIso());

  // Consumables form state
  const [consServiceId, setConsServiceId] = useState('');
  const [consProductId, setConsProductId] = useState('');
  const [consQty, setConsQty] = useState(1);

  // Custom role form state
  const [roleName, setRoleName] = useState('');
  const [rolePerms, setRolePerms] = useState<string[]>(['reports.branch', 'inventory.manage']);

  // Custom domain form state
  const [domBranchId, setDomBranchId] = useState(me.branches[0]?.id ?? '');
  const [customDomain, setCustomDomain] = useState('');

  // Shared reference queries (cached & gated cleanly)
  const productsQuery = useQuery({
    queryKey: ['products'],
    queryFn: () => apiFetch<{ products: Array<{ id: string; name: string }> }>('/api/v1/products'),
    enabled: isEnterprise && (tab === 'transfers' || tab === 'consumables'),
  });
  const servicesQuery = useQuery({
    queryKey: ['services'],
    queryFn: () => apiFetch<{ services: Array<{ id: string; name: string }> }>('/api/v1/services'),
    enabled: isEnterprise && tab === 'consumables',
  });
  const barbersQuery = useQuery({
    queryKey: ['barbers'],
    queryFn: () =>
      apiFetch<{ barbers: Array<{ id: string; name: string; branchName: string }> }>(
        '/api/v1/barbers',
      ),
    enabled: isEnterprise && tab === 'roaming',
  });
  const branchesQuery = useQuery({
    queryKey: ['branches'],
    queryFn: () => apiFetch<{ branches: BranchDomainRow[] }>('/api/v1/branches'),
    enabled: isEnterprise && tab === 'domain',
  });

  // Tab-specific queries
  const transfersQuery = useQuery({
    queryKey: ['enterprise', 'transfers'],
    queryFn: () => apiFetch<{ transfers: TransferRow[] }>('/api/v1/enterprise/transfers'),
    enabled: isEnterprise && tab === 'transfers',
  });

  const roamingQuery = useQuery({
    queryKey: ['enterprise', 'roaming'],
    queryFn: () => apiFetch<{ assignments: RoamingRow[] }>('/api/v1/enterprise/roaming'),
    enabled: isEnterprise && tab === 'roaming',
  });

  const consumablesQuery = useQuery({
    queryKey: ['enterprise', 'consumables'],
    queryFn: () => apiFetch<{ consumables: ConsumableRow[] }>('/api/v1/enterprise/consumables'),
    enabled: isEnterprise && tab === 'consumables',
  });

  const rolesQuery = useQuery({
    queryKey: ['enterprise', 'roles'],
    queryFn: () => apiFetch<{ roles: CustomRoleRow[] }>('/api/v1/enterprise/roles'),
    enabled: isEnterprise && tab === 'roles',
  });

  // Sync customDomain input when selected branch changes or branchesQuery loads
  const domainBranches = branchesQuery.data?.branches ?? [];
  const selectedDomainBranch = domainBranches.find((b) => b.id === domBranchId);

  useEffect(() => {
    if (!selectedDomainBranch) return;
    setCustomDomain(selectedDomainBranch.customDomain ?? '');
  }, [selectedDomainBranch?.id, selectedDomainBranch?.customDomain]);

  // Mutations (all 9 with onError handlers)
  const createTransferMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/enterprise/transfers', {
        method: 'POST',
        body: JSON.stringify({
          fromBranchId: tfFrom || null,
          toBranchId: tfTo,
          notes: tfNotes.trim() || null,
          items: [{ productId: tfProductId, qtySent: Math.max(1, tfQty) }],
        }),
      }),
    onSuccess: () => {
      setTransferSheetOpen(false);
      setTfNotes('');
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'transfers'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      showToast('Transfer stok dikirim (status: Dalam Pengiriman).', 'success');
    },
    onError: (err) => {
      showToast(describeError(err, 'Gagal mengirim transfer stok.'), 'error');
    },
  });

  const receiveTransferMut = useMutation({
    mutationFn: (id: string) => {
      setReceivingTransferId(id);
      return apiFetch(`/api/v1/enterprise/transfers/${id}/receive`, { method: 'POST' });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'transfers'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      showToast('Transfer stok diterima & stok cabang tujuan bertambah!', 'success');
    },
    onError: (err) => {
      showToast(describeError(err, 'Gagal menerima transfer stok.'), 'error');
    },
    onSettled: () => {
      setReceivingTransferId(null);
    },
  });

  const createRoamingMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/enterprise/roaming', {
        method: 'POST',
        body: JSON.stringify({
          barberId: roamBarberId,
          branchId: roamBranchId,
          validFrom: roamFrom,
          validTo: roamTo,
        }),
      }),
    onSuccess: () => {
      setRoamingSheetOpen(false);
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'roaming'] });
      showToast('Penugasan Barber Roaming disimpan.', 'success');
    },
    onError: (err) => {
      showToast(describeError(err, 'Gagal menyimpan jadwal Barber Roaming.'), 'error');
    },
  });

  const deleteRoamingMut = useMutation({
    mutationFn: (id: string) => {
      setDeletingRoamingId(id);
      return apiFetch(`/api/v1/enterprise/roaming/${id}`, { method: 'DELETE' });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'roaming'] });
      showToast('Penugasan roaming dihapus.', 'info');
    },
    onError: (err) => {
      showToast(describeError(err, 'Gagal menghapus jadwal roaming.'), 'error');
    },
    onSettled: () => {
      setDeletingRoamingId(null);
    },
  });

  const saveConsumableMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/enterprise/consumables', {
        method: 'PUT',
        body: JSON.stringify({
          serviceId: consServiceId,
          productId: consProductId,
          qtyPerService: Math.max(1, consQty),
        }),
      }),
    onSuccess: () => {
      setConsumableSheetOpen(false);
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'consumables'] });
      showToast('Resep bahan habis pakai (HPP) berhasil disimpan.', 'success');
    },
    onError: (err) => {
      showToast(describeError(err, 'Gagal menyimpan resep bahan habis pakai.'), 'error');
    },
  });

  const deleteConsumableMut = useMutation({
    mutationFn: (id: string) => {
      setDeletingConsumableId(id);
      return apiFetch(`/api/v1/enterprise/consumables/${id}`, { method: 'DELETE' });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'consumables'] });
      showToast('Resep bahan habis pakai dihapus.', 'info');
    },
    onError: (err) => {
      showToast(describeError(err, 'Gagal menghapus resep bahan.'), 'error');
    },
    onSettled: () => {
      setDeletingConsumableId(null);
    },
  });

  const createRoleMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/enterprise/roles', {
        method: 'POST',
        body: JSON.stringify({ name: roleName.trim(), permissions: rolePerms }),
      }),
    onSuccess: () => {
      setRoleName('');
      setRoleSheetOpen(false);
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'roles'] });
      showToast('Custom role baru berhasil dibuat.', 'success');
    },
    onError: (err) => {
      showToast(describeError(err, 'Gagal membuat custom role.'), 'error');
    },
  });

  const deleteRoleMut = useMutation({
    mutationFn: (id: string) => {
      setDeletingRoleId(id);
      return apiFetch(`/api/v1/enterprise/roles/${id}`, { method: 'DELETE' });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'roles'] });
      showToast('Custom role dihapus.', 'info');
    },
    onError: (err) => {
      showToast(describeError(err, 'Gagal menghapus custom role.'), 'error');
    },
    onSettled: () => {
      setDeletingRoleId(null);
    },
  });

  const saveDomainMut = useMutation({
    mutationFn: (nextDomain: string | null) =>
      apiFetch(`/api/v1/enterprise/branches/${domBranchId}/custom-domain`, {
        method: 'PATCH',
        body: JSON.stringify({ customDomain: nextDomain }),
      }),
    onSuccess: (_data, nextDomain) => {
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      showToast(
        nextDomain
          ? 'Custom Domain booking cabang diperbarui!'
          : 'Custom Domain cabang dinonaktifkan.',
        'success',
      );
    },
    onError: (err) => {
      showToast(describeError(err, 'Format custom domain tidak valid.'), 'error');
    },
  });

  async function handleConfirmReceiveTransfer(tf: TransferRow) {
    const ok = await confirmDialog({
      title: 'Terima Transfer Stok?',
      message:
        'Stok produk akan otomatis ditambahkan ke saldo inventory cabang tujuan dan dicatat pada Kartu Stok.',
      details: [
        { label: 'No. Transfer', value: tf.transferNumber },
        { label: 'Rute', value: `${tf.fromBranchName} → ${tf.toBranchName}` },
        {
          label: 'Item',
          value: tf.items.map((i) => `${i.productName} (${i.qtySent})`).join(', '),
        },
      ],
      confirmLabel: 'Ya, Terima Stok',
    });
    if (ok) receiveTransferMut.mutate(tf.id);
  }

  async function handleConfirmDeleteRoaming(row: RoamingRow) {
    const ok = await confirmDialog({
      title: 'Hapus Penugasan Roaming?',
      message: 'Barber tidak akan lagi muncul sebagai barber tamu di cabang tujuan.',
      details: [
        { label: 'Barber', value: row.barberName },
        { label: 'Cabang Tujuan', value: row.branchName },
      ],
      confirmLabel: 'Ya, Hapus',
      tone: 'danger',
    });
    if (ok) deleteRoamingMut.mutate(row.id);
  }

  async function handleConfirmDeleteConsumable(row: ConsumableRow) {
    const ok = await confirmDialog({
      title: 'Hapus Resep Bahan Habis Pakai?',
      message: 'Stok bahan ini tidak akan lagi dipotong otomatis saat layanan dibayar di POS.',
      details: [
        { label: 'Layanan', value: row.serviceName },
        { label: 'Bahan', value: `${row.productName} (${row.qtyPerService} ${row.productUnit})` },
      ],
      confirmLabel: 'Ya, Hapus',
      tone: 'danger',
    });
    if (ok) deleteConsumableMut.mutate(row.id);
  }

  async function handleConfirmDeleteRole(role: CustomRoleRow) {
    const ok = await confirmDialog({
      title: 'Hapus Custom Role?',
      message: 'Pastikan tidak ada pengguna yang masih bergantung pada custom role ini.',
      details: [
        { label: 'Nama Role', value: role.name },
        { label: 'Jumlah Izin', value: `${role.permissionsJson.length} izin akses` },
      ],
      confirmLabel: 'Ya, Hapus',
      tone: 'danger',
    });
    if (ok) deleteRoleMut.mutate(role.id);
  }

  if (!isEnterprise) {
    return (
      <PlanGateCard
        title="Enterprise Control Center"
        planName="Enterprise"
        description="Kelola jaringan multi-cabang & franchise dengan kontrol operasional terpusat, pelacakan HPP otomatis, dan white-label domain."
        benefits={[
          'Transfer stok antar cabang / gudang pusat dengan pelacakan In-Transit',
          'Penjadwalan Barber Roaming lintas cabang sesuai tanggal',
          'Pemotongan bahan habis pakai (HPP) otomatis per layanan POS',
          'Custom Role granular & Custom Domain Booking (White-Label)',
        ]}
        isOwner={me.user.baseRole === 'owner'}
      />
    );
  }

  const isSameTransferBranch = Boolean(tfFrom) && tfFrom === tfTo;
  const cnameTarget =
    typeof window !== 'undefined' ? window.location.hostname : 'app.barbersuite.id';

  const transfers = transfersQuery.data?.transfers ?? [];
  const assignments = roamingQuery.data?.assignments ?? [];
  const consumables = consumablesQuery.data?.consumables ?? [];
  const roles = rolesQuery.data?.roles ?? [];

  return (
    <div className="space-y-5">
      <FilterChips
        options={TAB_OPTIONS}
        value={tab}
        onChange={setTab}
        ariaLabel="Modul Enterprise"
        className="[&_button]:min-h-[42px]"
      />

      {/* ==================== TAB 1: STOCK TRANSFERS ==================== */}
      {tab === 'transfers' && (
        <div className="space-y-3">
          <PageActions
            actions={
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => {
                  if (!tfProductId && productsQuery.data?.products[0]) {
                    setTfProductId(productsQuery.data.products[0].id);
                  }
                  setTransferSheetOpen(true);
                }}
              >
                + Kirim Transfer Stok
              </Button>
            }
          >
            <p className="text-xs text-muted">
              Distribusi stok produk dari Gudang Pusat atau antar cabang dengan konfirmasi terima.
            </p>
          </PageActions>

          <SectionTitle>Daftar Pengiriman Stok</SectionTitle>

          {transfersQuery.isLoading ? (
            <ListSkeleton rows={3} />
          ) : transfersQuery.isError ? (
            <ErrorState
              error={transfersQuery.error}
              onRetry={() => void transfersQuery.refetch()}
              retrying={transfersQuery.isFetching}
            />
          ) : transfers.length === 0 ? (
            <EmptyState
              icon={<ArrowLeftRight className="h-6 w-6" />}
              title="Belum ada transfer stok"
              description="Kirim stok produk dari Gudang Pusat atau cabang lain dan pantau status pengirimannya."
              action={
                <Button
                  size="sm"
                  leftIcon={<Plus className="h-4 w-4" />}
                  onClick={() => setTransferSheetOpen(true)}
                >
                  + Kirim Transfer Pertama
                </Button>
              }
            />
          ) : (
            <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
              {transfers.map((tf) => {
                const isReceiving =
                  receiveTransferMut.isPending && receivingTransferId === tf.id;
                const received = tf.status === 'received';
                return (
                  <div
                    key={tf.id}
                    className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-brand-900">
                          {tf.transferNumber}
                        </span>
                        <Badge tone={received ? 'success' : 'warning'}>
                          {received ? 'Diterima' : 'Dalam Pengiriman'}
                        </Badge>
                      </div>
                      <p className="text-xs text-ink">
                        {tf.fromBranchName} → <strong>{tf.toBranchName}</strong>
                      </p>
                      <p className="text-xs tabular-nums text-muted">
                        Item: {tf.items.map((i) => `${i.productName} (${i.qtySent})`).join(', ')}
                      </p>
                    </div>

                    {tf.status === 'in_transit' && (
                      <Button
                        size="sm"
                        variant="success"
                        leftIcon={<CheckCircle2 className="h-4 w-4" />}
                        loading={isReceiving}
                        onClick={() => void handleConfirmReceiveTransfer(tf)}
                      >
                        Terima di Cabang Tujuan
                      </Button>
                    )}
                  </div>
                );
              })}
            </Card>
          )}
        </div>
      )}

      {/* ==================== TAB 2: BARBER ROAMING ==================== */}
      {tab === 'roaming' && (
        <div className="space-y-3">
          <PageActions
            actions={
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => {
                  if (!roamBarberId && barbersQuery.data?.barbers[0]) {
                    setRoamBarberId(barbersQuery.data.barbers[0].id);
                  }
                  setRoamingSheetOpen(true);
                }}
              >
                + Tugaskan Barber
              </Button>
            }
          >
            <p className="text-xs text-muted">
              Izinkan barber bertugas sementara di cabang lain tanpa memindahkan cabang asalnya.
            </p>
          </PageActions>

          <SectionTitle>Jadwal Barber Roaming</SectionTitle>

          {roamingQuery.isLoading ? (
            <ListSkeleton rows={3} />
          ) : roamingQuery.isError ? (
            <ErrorState
              error={roamingQuery.error}
              onRetry={() => void roamingQuery.refetch()}
              retrying={roamingQuery.isFetching}
            />
          ) : assignments.length === 0 ? (
            <EmptyState
              icon={<UserPlus className="h-6 w-6" />}
              title="Belum ada jadwal roaming"
              description="Tugaskan barber ke cabang lain pada rentang tanggal tertentu (mis. akhir pekan / backup cabang ramai)."
              action={
                <Button
                  size="sm"
                  leftIcon={<Plus className="h-4 w-4" />}
                  onClick={() => setRoamingSheetOpen(true)}
                >
                  + Tambah Penugasan Roaming
                </Button>
              }
            />
          ) : (
            <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
              {assignments.map((a) => {
                const isDeleting =
                  deleteRoamingMut.isPending && deletingRoamingId === a.id;
                return (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-3 p-4 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-bold text-brand-900">
                          {a.barberName} → {a.branchName}
                        </p>
                        <Badge tone="brand">Roaming</Badge>
                      </div>
                      <p className="mt-0.5 tabular-nums text-muted">
                        Berlaku {formatDateId(a.validFrom)} s/d {formatDateId(a.validTo)}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Hapus roaming ${a.barberName}`}
                      disabled={isDeleting}
                      onClick={() => void handleConfirmDeleteRoaming(a)}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-danger transition hover:bg-red-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </Card>
          )}
        </div>
      )}

      {/* ==================== TAB 3: CONSUMABLES / HPP ==================== */}
      {tab === 'consumables' && (
        <div className="space-y-3">
          <PageActions
            actions={
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => setConsumableSheetOpen(true)}
              >
                + Tambah Resep HPP
              </Button>
            }
          >
            <p className="text-xs text-muted">
              Hubungkan layanan dengan bahan habis pakai (silet, shampoo, handuk sekali pakai) agar
              stok terpotong otomatis.
            </p>
          </PageActions>

          <SectionTitle>Resep Bahan Habis Pakai per Layanan</SectionTitle>

          {consumablesQuery.isLoading ? (
            <ListSkeleton rows={3} />
          ) : consumablesQuery.isError ? (
            <ErrorState
              error={consumablesQuery.error}
              onRetry={() => void consumablesQuery.refetch()}
              retrying={consumablesQuery.isFetching}
            />
          ) : consumables.length === 0 ? (
            <EmptyState
              icon={<FlaskConical className="h-6 w-6" />}
              title="Belum ada resep bahan habis pakai"
              description="Atur pemakaian produk/bahan otomatis setiap kali suatu layanan selesai dibayar di POS."
              action={
                <Button
                  size="sm"
                  leftIcon={<Plus className="h-4 w-4" />}
                  onClick={() => setConsumableSheetOpen(true)}
                >
                  + Buat Resep HPP Pertama
                </Button>
              }
            />
          ) : (
            <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
              {consumables.map((c) => {
                const isDeleting =
                  deleteConsumableMut.isPending && deletingConsumableId === c.id;
                return (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-3 p-4 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-brand-900">
                        {c.serviceName} → {c.productName}{' '}
                        <span className="font-semibold tabular-nums text-brand-700">
                          ({c.qtyPerService} {c.productUnit})
                        </span>
                      </p>
                      <p className="mt-0.5 tabular-nums text-muted">
                        Estimasi HPP Bahan: <strong>{formatRupiah(c.estimatedHpp)}</strong> /
                        layanan
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Hapus resep ${c.serviceName} - ${c.productName}`}
                      disabled={isDeleting}
                      onClick={() => void handleConfirmDeleteConsumable(c)}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-danger transition hover:bg-red-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </Card>
          )}
        </div>
      )}

      {/* ==================== TAB 4: CUSTOM ROLES ==================== */}
      {tab === 'roles' && (
        <div className="space-y-3">
          <PageActions
            actions={
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => setRoleSheetOpen(true)}
              >
                + Buat Custom Role
              </Button>
            }
          >
            <p className="text-xs text-muted">
              Susun kombinasi hak akses spesifik untuk posisi khusus seperti Supervisor Area atau
              Admin Gudang.
            </p>
          </PageActions>

          <SectionTitle>Daftar Custom Role</SectionTitle>

          {rolesQuery.isLoading ? (
            <ListSkeleton rows={3} />
          ) : rolesQuery.isError ? (
            <ErrorState
              error={rolesQuery.error}
              onRetry={() => void rolesQuery.refetch()}
              retrying={rolesQuery.isFetching}
            />
          ) : roles.length === 0 ? (
            <EmptyState
              icon={<ShieldCheck className="h-6 w-6" />}
              title="Belum ada custom role"
              description="Buat custom role dengan izin granular sesuai struktur organisasi franchise Anda."
              action={
                <Button
                  size="sm"
                  leftIcon={<Plus className="h-4 w-4" />}
                  onClick={() => setRoleSheetOpen(true)}
                >
                  + Buat Custom Role Pertama
                </Button>
              }
            />
          ) : (
            <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
              {roles.map((r) => {
                const isDeleting = deleteRoleMut.isPending && deletingRoleId === r.id;
                return (
                  <div
                    key={r.id}
                    className="flex items-start justify-between gap-3 p-4 text-xs"
                  >
                    <div className="min-w-0 space-y-2">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-bold text-brand-900">{r.name}</p>
                        <Badge tone="brand">{r.permissionsJson.length} Izin</Badge>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {r.permissionsJson.map((perm) => (
                          <Badge key={perm} tone="neutral">
                            {permissionLabel(perm)}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Hapus custom role ${r.name}`}
                      disabled={isDeleting}
                      onClick={() => void handleConfirmDeleteRole(r)}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-danger transition hover:bg-red-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </Card>
          )}
        </div>
      )}

      {/* ==================== TAB 5: CUSTOM DOMAIN ==================== */}
      {tab === 'domain' && (
        <div className="space-y-3">
          <SectionTitle>Custom Domain Halaman Booking (White-Label)</SectionTitle>

          {branchesQuery.isLoading ? (
            <ListSkeleton rows={2} />
          ) : branchesQuery.isError ? (
            <ErrorState
              error={branchesQuery.error}
              onRetry={() => void branchesQuery.refetch()}
              retrying={branchesQuery.isFetching}
            />
          ) : domainBranches.length === 0 ? (
            <EmptyState
              icon={<Globe className="h-6 w-6" />}
              title="Belum ada cabang"
              description="Tambahkan cabang terlebih dahulu untuk menghubungkan custom domain booking."
            />
          ) : (
            <Card className="max-w-xl space-y-4">
              <Select
                label="Pilih Cabang"
                value={domBranchId}
                onChange={(e) => setDomBranchId(e.target.value)}
              >
                {domainBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} {b.customDomain ? `(${b.customDomain})` : ''}
                  </option>
                ))}
              </Select>

              {/* Current Domain Status */}
              <div className="space-y-1.5 rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-muted">Status Domain Saat Ini</span>
                  {selectedDomainBranch?.customDomain ? (
                    <Badge tone="success">Domain Kustom Aktif</Badge>
                  ) : (
                    <Badge tone="neutral">Link Standar</Badge>
                  )}
                </div>
                {selectedDomainBranch?.customDomain ? (
                  <a
                    href={`https://${selectedDomainBranch.customDomain}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-sm font-bold text-brand-700 hover:underline"
                  >
                    <span>https://{selectedDomainBranch.customDomain}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  <p className="text-ink">
                    Menggunakan link bawaan:{' '}
                    <code className="rounded bg-white px-1.5 py-0.5 font-mono">
                      /book/{selectedDomainBranch?.slug ?? ''}
                    </code>
                  </p>
                )}
              </div>

              {/* DNS CNAME Instructions */}
              <div className="space-y-2 rounded-xl border border-brand-200 bg-brand-50/40 p-3.5 text-xs">
                <p className="font-bold text-brand-900">Petunjuk Konfigurasi DNS (CNAME)</p>
                <p className="text-muted">
                  Buat record <strong>CNAME</strong> pada panel DNS domain Anda dan arahkan ke
                  target server berikut (SSL HTTPS aktif otomatis via Caddy On-Demand TLS):
                </p>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2">
                  <div>
                    <p className="text-[10px] font-semibold uppercase text-muted">Target CNAME</p>
                    <p className="font-mono text-xs font-bold text-brand-900">{cnameTarget}</p>
                  </div>
                  <CopyButton
                    text={cnameTarget}
                    label="Salin CNAME"
                    successMessage="Target CNAME disalin."
                  />
                </div>
              </div>

              <Input
                label="Custom Domain Booking"
                placeholder="booking.barbershopanda.com"
                hint="Masukkan subdomain tanpa https:// (kosongkan untuk kembali ke link standar)."
                value={customDomain}
                onChange={(e) => setCustomDomain(e.target.value)}
              />

              <div className="flex flex-wrap gap-2">
                <Button
                  loading={saveDomainMut.isPending}
                  disabled={!domBranchId}
                  onClick={() => saveDomainMut.mutate(customDomain.trim().toLowerCase() || null)}
                >
                  Simpan Custom Domain
                </Button>
                {selectedDomainBranch?.customDomain && (
                  <Button
                    variant="ghost"
                    disabled={saveDomainMut.isPending}
                    onClick={() => {
                      setCustomDomain('');
                      saveDomainMut.mutate(null);
                    }}
                  >
                    Reset ke Link Standar
                  </Button>
                )}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* ==================== BOTTOM SHEETS ==================== */}

      {/* 1. Stock Transfer Sheet */}
      <BottomSheet
        open={transferSheetOpen}
        onClose={() => setTransferSheetOpen(false)}
        title="Kirim Transfer Stok"
        description="Pilih sumber pengiriman, cabang tujuan, dan jumlah produk."
        footer={
          <div className="flex gap-2">
            <Button
              variant="ghost"
              fullWidth
              onClick={() => setTransferSheetOpen(false)}
              disabled={createTransferMut.isPending}
            >
              Batal
            </Button>
            <Button
              fullWidth
              leftIcon={<Plus className="h-4 w-4" />}
              disabled={!tfTo || !tfProductId || tfQty < 1 || isSameTransferBranch}
              loading={createTransferMut.isPending}
              onClick={() => createTransferMut.mutate()}
            >
              Kirim Stok
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Select
            label="Sumber Stok (Asal)"
            value={tfFrom}
            onChange={(e) => setTfFrom(e.target.value)}
          >
            <option value="">Gudang Pusat</option>
            {me.branches.map((b) => (
              <option key={b.id} value={b.id}>
                Cabang: {b.name}
              </option>
            ))}
          </Select>

          <Select
            label="Cabang Tujuan"
            value={tfTo}
            error={
              isSameTransferBranch
                ? 'Cabang asal dan cabang tujuan tidak boleh sama.'
                : undefined
            }
            onChange={(e) => setTfTo(e.target.value)}
          >
            {me.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>

          <Select
            label="Produk yang Dikirim"
            value={tfProductId}
            onChange={(e) => setTfProductId(e.target.value)}
          >
            <option value="">-- Pilih Produk --</option>
            {productsQuery.data?.products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>

          <CurrencyInput
            label="Jumlah Dikirim (Qty)"
            noPrefix
            value={tfQty}
            onChange={setTfQty}
          />

          <Input
            label="Catatan Pengiriman (Opsional)"
            placeholder="Mis. Kurir internal pagi"
            value={tfNotes}
            onChange={(e) => setTfNotes(e.target.value)}
          />
        </div>
      </BottomSheet>

      {/* 2. Barber Roaming Sheet */}
      <BottomSheet
        open={roamingSheetOpen}
        onClose={() => setRoamingSheetOpen(false)}
        title="Tugaskan Barber Roaming"
        description="Barber akan otomatis tampil di POS cabang tujuan selama periode aktif."
        footer={
          <div className="flex gap-2">
            <Button
              variant="ghost"
              fullWidth
              onClick={() => setRoamingSheetOpen(false)}
              disabled={createRoamingMut.isPending}
            >
              Batal
            </Button>
            <Button
              fullWidth
              leftIcon={<Plus className="h-4 w-4" />}
              disabled={!roamBarberId || !roamBranchId || !roamFrom || !roamTo || roamTo < roamFrom}
              loading={createRoamingMut.isPending}
              onClick={() => createRoamingMut.mutate()}
            >
              Simpan Penugasan
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Select
            label="Pilih Barber"
            value={roamBarberId}
            onChange={(e) => setRoamBarberId(e.target.value)}
          >
            <option value="">-- Pilih Barber --</option>
            {barbersQuery.data?.barbers.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} (Asal: {b.branchName})
              </option>
            ))}
          </Select>

          <Select
            label="Cabang Tujuan Roaming"
            value={roamBranchId}
            onChange={(e) => setRoamBranchId(e.target.value)}
          >
            {me.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Tanggal Mulai"
              type="date"
              value={roamFrom}
              onChange={(e) => {
                setRoamFrom(e.target.value);
                if (roamTo < e.target.value) setRoamTo(e.target.value);
              }}
            />
            <Input
              label="Tanggal Selesai"
              type="date"
              min={roamFrom}
              value={roamTo}
              onChange={(e) => setRoamTo(e.target.value)}
            />
          </div>
        </div>
      </BottomSheet>

      {/* 3. Consumable HPP Sheet */}
      <BottomSheet
        open={consumableSheetOpen}
        onClose={() => setConsumableSheetOpen(false)}
        title="Tambah Resep Bahan Habis Pakai"
        description="Stok bahan akan otomatis dipotong setiap layanan diselesaikan di POS."
        footer={
          <div className="flex gap-2">
            <Button
              variant="ghost"
              fullWidth
              onClick={() => setConsumableSheetOpen(false)}
              disabled={saveConsumableMut.isPending}
            >
              Batal
            </Button>
            <Button
              fullWidth
              leftIcon={<Plus className="h-4 w-4" />}
              disabled={!consServiceId || !consProductId || consQty < 1}
              loading={saveConsumableMut.isPending}
              onClick={() => saveConsumableMut.mutate()}
            >
              Simpan Resep HPP
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Select
            label="Pilih Layanan"
            value={consServiceId}
            onChange={(e) => setConsServiceId(e.target.value)}
          >
            <option value="">-- Pilih Layanan --</option>
            {servicesQuery.data?.services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>

          <Select
            label="Pilih Bahan / Produk"
            value={consProductId}
            onChange={(e) => setConsProductId(e.target.value)}
          >
            <option value="">-- Pilih Bahan --</option>
            {productsQuery.data?.products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>

          <CurrencyInput
            label="Jumlah Pemakaian per 1× Layanan"
            noPrefix
            value={consQty}
            onChange={setConsQty}
          />
        </div>
      </BottomSheet>

      {/* 4. Custom Role Sheet */}
      <BottomSheet
        open={roleSheetOpen}
        onClose={() => setRoleSheetOpen(false)}
        title="Buat Custom Role Granular"
        description="Pilih minimal 1 izin akses untuk custom role baru."
        footer={
          <div className="flex gap-2">
            <Button
              variant="ghost"
              fullWidth
              onClick={() => setRoleSheetOpen(false)}
              disabled={createRoleMut.isPending}
            >
              Batal
            </Button>
            <Button
              fullWidth
              leftIcon={<Plus className="h-4 w-4" />}
              disabled={roleName.trim().length < 2 || rolePerms.length === 0}
              loading={createRoleMut.isPending}
              onClick={() => createRoleMut.mutate()}
            >
              Simpan Custom Role ({rolePerms.length})
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label="Nama Custom Role"
            placeholder="Mis. Supervisor Area / Admin Gudang"
            value={roleName}
            onChange={(e) => setRoleName(e.target.value)}
          />

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-ink">
                Hak Akses ({rolePerms.length} dipilih)
              </span>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setRolePerms([...ROLE_PERMISSIONS.owner])}
                  className="font-semibold text-brand-700 hover:underline"
                >
                  Pilih Semua
                </button>
                <span className="text-stone-300">•</span>
                <button
                  type="button"
                  onClick={() => setRolePerms([])}
                  className="font-semibold text-muted hover:text-ink hover:underline"
                >
                  Kosongkan
                </button>
              </div>
            </div>

            {rolePerms.length === 0 && (
              <p className="text-xs font-medium text-danger">
                Pilih minimal 1 hak akses untuk menyimpan role.
              </p>
            )}

            <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-2xl border border-stone-200 bg-stone-50 p-2.5">
              {ROLE_PERMISSIONS.owner.map((perm) => {
                const checked = rolePerms.includes(perm);
                return (
                  <label
                    key={perm}
                    className={`flex min-h-[42px] cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-xs transition ${
                      checked
                        ? 'border-brand-300 bg-white font-semibold text-brand-900'
                        : 'border-transparent bg-white/60 text-ink hover:bg-white'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setRolePerms((prev) =>
                          e.target.checked ? [...prev, perm] : prev.filter((p) => p !== perm),
                        )
                      }
                      className="h-4 w-4 shrink-0 rounded border-stone-300 text-brand-600 focus:ring-brand-600"
                    />
                    <span className="flex-1">{permissionLabel(perm)}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
