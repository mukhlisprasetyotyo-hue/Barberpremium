import { formatRupiah } from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ClipboardCheck,
  History,
  Minus,
  Package,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { FilterChips, PageActions, SectionTitle } from '@/components/ui/FilterChips';
import { Input } from '@/components/ui/Input';
import { BottomSheet } from '@/components/ui/Modal';
import { SearchInput } from '@/components/ui/SearchInput';
import { Select } from '@/components/ui/Select';
import {
  EmptyState,
  ErrorState,
  ListSkeleton,
  PlanGateCard,
} from '@/components/ui/StateViews';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { formatDateTimeId } from '@/lib/date';
import { type MeResponse, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';

interface StockProduct {
  id: string;
  sku: string | null;
  name: string;
  unit: string;
  sellPrice: number;
  costPrice: number;
  commissionType: 'none' | 'percent' | 'fixed';
  commissionValue: number;
  qtyOnHand: number;
  minStockAlert: number;
  isLowStock: boolean;
}

interface MovementRow {
  id: string;
  productName: string;
  branchName: string | null;
  movementType: string;
  qtyDelta: number;
  qtyAfter: number;
  note: string | null;
  createdAt: string;
}

type StockFilter = 'all' | 'low';
type ProductCommType = 'none' | 'fixed' | 'percent';

const MOVEMENT_LABELS: Record<string, string> = {
  in: 'Restock Masuk',
  out: 'Penjualan POS',
  sale_out: 'Penjualan POS',
  void_in: 'Retur Void',
  opname_adjust: 'Penyesuaian Opname',
  transfer_in: 'Transfer Masuk',
  transfer_out: 'Transfer Keluar',
  consumable_out: 'Pemakaian Bahan',
};

export function InventoryPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const activeBranchId = useAuthStore((s) => s.session?.activeBranchId) ?? me.branches[0]?.id ?? '';
  const canInventory = me.subscription.features.inventory_management;

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [showAllMovements, setShowAllMovements] = useState(false);

  // Add Product Sheet state
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [sellPrice, setSellPrice] = useState(65_000);
  const [costPrice, setCostPrice] = useState(35_000);
  const [commType, setCommType] = useState<ProductCommType>('fixed');
  const [commValue, setCommValue] = useState(5_000);

  // Restock Sheet state
  const [restockTarget, setRestockTarget] = useState<StockProduct | null>(null);
  const [restockQty, setRestockQty] = useState(10);
  const [restockNote, setRestockNote] = useState('');

  // Stock Opname Sheet state
  const [opnameTarget, setOpnameTarget] = useState<StockProduct | null>(null);
  const [opnameActualQty, setOpnameActualQty] = useState(0);
  const [opnameNote, setOpnameNote] = useState('');

  const invQuery = useQuery({
    queryKey: ['inventory', activeBranchId],
    queryFn: () =>
      apiFetch<{ items: StockProduct[]; lowStockCount: number }>(
        `/api/v1/inventory?branchId=${activeBranchId}`,
      ),
    enabled: canInventory && Boolean(activeBranchId),
  });

  const movQuery = useQuery({
    queryKey: ['inventory', 'movements', activeBranchId],
    queryFn: () =>
      apiFetch<{ movements: MovementRow[] }>(
        `/api/v1/inventory/movements?branchId=${activeBranchId}`,
      ),
    enabled: canInventory && Boolean(activeBranchId),
  });

  const createProdMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/products', {
        method: 'POST',
        body: JSON.stringify({
          sku: sku.trim() || null,
          name: name.trim(),
          sellPrice,
          costPrice,
          commissionType: commType,
          commissionValue: commType === 'none' ? 0 : commValue,
        }),
      }),
    onSuccess: () => {
      setName('');
      setSku('');
      setAddOpen(false);
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      showToast('Produk retail baru ditambahkan.', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal tambah produk.', 'error');
    },
  });

  const restockMutation = useMutation({
    mutationFn: (payload: { productId: string; qtyAdded: number; note: string | null }) =>
      apiFetch('/api/v1/inventory/restock', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId,
          productId: payload.productId,
          qtyAdded: payload.qtyAdded,
          note: payload.note,
        }),
      }),
    onSuccess: () => {
      setRestockTarget(null);
      setRestockNote('');
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      showToast('Stok produk berhasil ditambahkan.', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Restock gagal.', 'error');
    },
  });

  const opnameMutation = useMutation({
    mutationFn: (payload: { productId: string; actualQty: number; note: string | null }) =>
      apiFetch('/api/v1/inventory/opname', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId,
          productId: payload.productId,
          actualQty: payload.actualQty,
          note: payload.note,
        }),
      }),
    onSuccess: () => {
      setOpnameTarget(null);
      setOpnameNote('');
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      showToast('Stok opname tersimpan & tercatat di Audit Log.', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Opname gagal.', 'error');
    },
  });

  const allItems = invQuery.data?.items ?? [];
  const lowStockCount = invQuery.data?.lowStockCount ?? 0;

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allItems.filter((item) => {
      if (filter === 'low' && !item.isLowStock) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.sku ? item.sku.toLowerCase().includes(q) : false)
      );
    });
  }, [allItems, filter, search]);

  if (!canInventory) {
    return (
      <PlanGateCard
        title="Inventory Stok Produk per Cabang"
        planName="Bisnis"
        description="Kontrol stok pomade & produk retail per cabang lengkap dengan restock, stok opname fisik, dan kartu stok otomatis."
        benefits={[
          'Pemantauan sisa stok real-time & peringatan stok menipis',
          'Pencatatan barang masuk (restock) & penyesuaian stok opname',
          'Riwayat mutasi kartu stok terintegrasi dengan kasir POS',
        ]}
        isOwner={me.user.baseRole === 'owner'}
      />
    );
  }

  const movements = movQuery.data?.movements ?? [];
  const displayedMovements = showAllMovements ? movements : movements.slice(0, 10);
  const opnameVariance = opnameTarget ? opnameActualQty - opnameTarget.qtyOnHand : 0;

  return (
    <div className="space-y-5">
      <PageActions
        actions={
          <Button
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setAddOpen(true)}
          >
            + Tambah Produk
          </Button>
        }
      >
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Cari nama produk atau SKU…"
        />
      </PageActions>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <FilterChips
          options={[
            { value: 'all', label: 'Semua Produk', count: allItems.length },
            { value: 'low', label: `Stok Menipis (${lowStockCount})` },
          ]}
          value={filter}
          onChange={setFilter}
          ariaLabel="Filter stok produk"
        />

        {lowStockCount > 0 && (
          <Badge tone="danger">
            <AlertTriangle className="h-3.5 w-3.5" />
            {lowStockCount} perlu restock
          </Badge>
        )}
      </div>

      {/* Stock List */}
      <div className="space-y-2.5">
        <SectionTitle>Daftar Stok Cabang Aktif</SectionTitle>

        {invQuery.isLoading ? (
          <ListSkeleton rows={4} />
        ) : invQuery.isError ? (
          <ErrorState
            error={invQuery.error}
            onRetry={() => void invQuery.refetch()}
            retrying={invQuery.isFetching}
          />
        ) : allItems.length === 0 ? (
          <EmptyState
            icon={<Package className="h-6 w-6" />}
            title="Belum ada produk retail"
            description="Tambahkan pomade, hair tonic, atau produk retail lainnya untuk melacak stok per cabang."
            action={
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => setAddOpen(true)}
              >
                + Tambah Produk Pertama
              </Button>
            }
          />
        ) : filteredItems.length === 0 ? (
          <EmptyState
            icon={<Package className="h-6 w-6" />}
            title="Produk tidak ditemukan"
            description="Coba ubah kata kunci pencarian atau pilih filter Semua Produk."
          />
        ) : (
          <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700">
                    <Package className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-brand-900">{item.name}</span>
                      {item.sku && <Badge tone="neutral">{item.sku}</Badge>}
                      {item.isLowStock && <Badge tone="danger">Stok Menipis</Badge>}
                    </div>
                    <p className="mt-0.5 text-xs tabular-nums text-muted">
                      Jual <strong className="text-ink">{formatRupiah(item.sellPrice)}</strong> •
                      HPP {formatRupiah(item.costPrice)} • Stok:{' '}
                      <strong className={item.isLowStock ? 'text-danger' : 'text-ink'}>
                        {item.qtyOnHand} {item.unit}
                      </strong>{' '}
                      (min. {item.minStockAlert})
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 sm:shrink-0">
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setRestockTarget(item);
                      setRestockQty(10);
                      setRestockNote('');
                    }}
                  >
                    Restock
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setOpnameTarget(item);
                      setOpnameActualQty(item.qtyOnHand);
                      setOpnameNote('');
                    }}
                  >
                    Opname
                  </Button>
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>

      {/* Stock Movement Ledger */}
      <div className="space-y-2.5">
        <SectionTitle
          right={
            movements.length > 10 ? (
              <button
                type="button"
                onClick={() => setShowAllMovements((v) => !v)}
                className="min-h-[36px] rounded-lg px-2 text-xs font-semibold text-brand-700 hover:bg-stone-100"
              >
                {showAllMovements ? 'Tampilkan Ringkas' : `Lihat Semua (${movements.length})`}
              </button>
            ) : undefined
          }
        >
          Kartu Stok (Mutasi Terakhir)
        </SectionTitle>

        {movQuery.isLoading ? (
          <ListSkeleton rows={3} />
        ) : movQuery.isError ? (
          <ErrorState
            compact
            error={movQuery.error}
            onRetry={() => void movQuery.refetch()}
            retrying={movQuery.isFetching}
          />
        ) : movements.length === 0 ? (
          <EmptyState
            icon={<History className="h-6 w-6" />}
            title="Belum ada mutasi stok"
            description="Catatan restock, penjualan produk di POS, dan stok opname akan tampil di sini."
          />
        ) : (
          <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
            {displayedMovements.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-ink">
                    {m.productName} •{' '}
                    <span className="text-muted">
                      {MOVEMENT_LABELS[m.movementType] ?? m.movementType}
                    </span>
                  </p>
                  <p className="mt-0.5 truncate text-[11px] tabular-nums text-muted">
                    {m.note ?? '-'} • {formatDateTimeId(m.createdAt)}
                  </p>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <span
                    className={`font-bold ${m.qtyDelta >= 0 ? 'text-success' : 'text-danger'}`}
                  >
                    {m.qtyDelta >= 0 ? `+${m.qtyDelta}` : m.qtyDelta}
                  </span>
                  <p className="text-[11px] text-muted">Sisa: {m.qtyAfter}</p>
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>

      {/* BottomSheet: Add Product */}
      <BottomSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Tambah Produk Retail"
        description="Produk akan tersedia di semua cabang untuk dijual melalui POS."
        footer={
          <div className="flex gap-2">
            <Button
              variant="ghost"
              fullWidth
              onClick={() => setAddOpen(false)}
              disabled={createProdMutation.isPending}
            >
              Batal
            </Button>
            <Button
              fullWidth
              leftIcon={<Plus className="h-4 w-4" />}
              disabled={name.trim().length < 2}
              loading={createProdMutation.isPending}
              onClick={() => createProdMutation.mutate()}
            >
              Simpan Produk
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label="Nama Produk"
            placeholder="Mis. Pomade Waterbased 100g"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label="SKU / Kode Barang (Opsional)"
            placeholder="Mis. PMD-001"
            value={sku}
            onChange={(e) => setSku(e.target.value)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <CurrencyInput
              label="Harga Jual"
              value={sellPrice}
              onChange={setSellPrice}
            />
            <CurrencyInput
              label="Harga Modal (HPP)"
              value={costPrice}
              onChange={setCostPrice}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Tipe Komisi"
              value={commType}
              onChange={(e) => {
                const next = e.target.value as ProductCommType;
                setCommType(next);
                if (next === 'percent' && commValue > 100) setCommValue(10);
                if (next === 'fixed' && commValue <= 100) setCommValue(5_000);
              }}
            >
              <option value="fixed">Nominal Tetap / pcs</option>
              <option value="percent">Persen (%) Harga Jual</option>
              <option value="none">Tanpa Komisi</option>
            </Select>
            <CurrencyInput
              label="Nilai Komisi"
              value={commType === 'none' ? 0 : commValue}
              onChange={setCommValue}
              disabled={commType === 'none'}
              noPrefix={commType === 'percent'}
              suffix={commType === 'percent' ? '%' : undefined}
              max={commType === 'percent' ? 100 : undefined}
            />
          </div>
        </div>
      </BottomSheet>

      {/* BottomSheet: Restock */}
      <BottomSheet
        open={Boolean(restockTarget)}
        onClose={() => {
          if (!restockMutation.isPending) setRestockTarget(null);
        }}
        title={restockTarget ? `Restock — ${restockTarget.name}` : 'Restock Produk'}
        description={
          restockTarget
            ? `Stok saat ini: ${restockTarget.qtyOnHand} ${restockTarget.unit}`
            : undefined
        }
        footer={
          restockTarget ? (
            <div className="flex gap-2">
              <Button
                variant="ghost"
                fullWidth
                onClick={() => setRestockTarget(null)}
                disabled={restockMutation.isPending}
              >
                Batal
              </Button>
              <Button
                fullWidth
                leftIcon={<RefreshCw className="h-4 w-4" />}
                disabled={restockQty < 1}
                loading={restockMutation.isPending}
                onClick={() =>
                  restockMutation.mutate({
                    productId: restockTarget.id,
                    qtyAdded: restockQty,
                    note: restockNote.trim() || null,
                  })
                }
              >
                Tambah Stok (+{restockQty})
              </Button>
            </div>
          ) : undefined
        }
      >
        {restockTarget && (
          <div className="space-y-4">
            <div className="flex items-end gap-2">
              <Button
                variant="outline"
                aria-label="Kurangi jumlah restock"
                className="h-11 w-11 shrink-0 !px-0"
                disabled={restockQty <= 1}
                onClick={() => setRestockQty((q) => Math.max(1, q - 1))}
              >
                <Minus className="h-4 w-4" />
              </Button>
              <CurrencyInput
                className="flex-1"
                label="Jumlah Barang Masuk"
                noPrefix
                suffix={restockTarget.unit}
                value={restockQty}
                onChange={setRestockQty}
              />
              <Button
                variant="outline"
                aria-label="Tambah jumlah restock"
                className="h-11 w-11 shrink-0 !px-0"
                onClick={() => setRestockQty((q) => q + 1)}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs">
              <span className="text-muted">Stok setelah restock</span>
              <strong className="tabular-nums text-brand-900">
                {restockTarget.qtyOnHand + restockQty} {restockTarget.unit}
              </strong>
            </div>

            <Input
              label="Catatan (Opsional)"
              placeholder="Mis. Belanja supplier grosir"
              value={restockNote}
              onChange={(e) => setRestockNote(e.target.value)}
            />
          </div>
        )}
      </BottomSheet>

      {/* BottomSheet: Stock Opname */}
      <BottomSheet
        open={Boolean(opnameTarget)}
        onClose={() => {
          if (!opnameMutation.isPending) setOpnameTarget(null);
        }}
        title={opnameTarget ? `Stok Opname — ${opnameTarget.name}` : 'Stok Opname'}
        description={
          opnameTarget
            ? `Stok tercatat di sistem: ${opnameTarget.qtyOnHand} ${opnameTarget.unit}`
            : undefined
        }
        footer={
          opnameTarget ? (
            <div className="flex gap-2">
              <Button
                variant="ghost"
                fullWidth
                onClick={() => setOpnameTarget(null)}
                disabled={opnameMutation.isPending}
              >
                Batal
              </Button>
              <Button
                variant="secondary"
                fullWidth
                leftIcon={<ClipboardCheck className="h-4 w-4" />}
                loading={opnameMutation.isPending}
                onClick={() =>
                  opnameMutation.mutate({
                    productId: opnameTarget.id,
                    actualQty: opnameActualQty,
                    note: opnameNote.trim() || null,
                  })
                }
              >
                Simpan Hasil Opname
              </Button>
            </div>
          ) : undefined
        }
      >
        {opnameTarget && (
          <div className="space-y-4">
            <div className="flex items-end gap-2">
              <Button
                variant="outline"
                aria-label="Kurangi stok fisik"
                className="h-11 w-11 shrink-0 !px-0"
                disabled={opnameActualQty <= 0}
                onClick={() => setOpnameActualQty((q) => Math.max(0, q - 1))}
              >
                <Minus className="h-4 w-4" />
              </Button>
              <CurrencyInput
                className="flex-1"
                label="Hasil Hitung Fisik Aktual"
                noPrefix
                placeholder="0"
                suffix={opnameTarget.unit}
                value={opnameActualQty}
                onChange={setOpnameActualQty}
              />
              <Button
                variant="outline"
                aria-label="Tambah stok fisik"
                className="h-11 w-11 shrink-0 !px-0"
                onClick={() => setOpnameActualQty((q) => q + 1)}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>

            <div className="space-y-1.5 rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted">Stok Sistem Sebelumnya</span>
                <span className="font-semibold tabular-nums text-ink">
                  {opnameTarget.qtyOnHand} {opnameTarget.unit}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">Selisih Fisik (Variance)</span>
                <strong
                  className={`tabular-nums ${
                    opnameVariance === 0
                      ? 'text-ink'
                      : opnameVariance > 0
                        ? 'text-success'
                        : 'text-danger'
                  }`}
                >
                  {opnameVariance > 0
                    ? `+${opnameVariance} ${opnameTarget.unit}`
                    : opnameVariance < 0
                      ? `${opnameVariance} ${opnameTarget.unit}`
                      : `Sesuai (0 ${opnameTarget.unit})`}
                </strong>
              </div>
            </div>

            <Input
              label="Catatan Opname (Opsional)"
              placeholder="Mis. 1 botol pecah / sample display"
              value={opnameNote}
              onChange={(e) => setOpnameNote(e.target.value)}
            />
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
