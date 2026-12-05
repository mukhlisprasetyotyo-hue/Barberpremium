import {
  type PosPaymentMethod,
  formatPhoneDisplay,
  formatRupiah,
} from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Gift, Package, Plus, Search, UserCheck, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { PageActions, SectionTitle } from '@/components/ui/FilterChips';
import { Input } from '@/components/ui/Input';
import { BottomSheet } from '@/components/ui/Modal';
import { SearchInput } from '@/components/ui/SearchInput';
import { Select } from '@/components/ui/Select';
import { EmptyState, ErrorState, ListSkeleton, PlanGateCard } from '@/components/ui/StateViews';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { formatDateId } from '@/lib/date';
import { type MeResponse, useAuthStore } from '@/stores/authStore';
import { confirmDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';

interface PkgRow {
  id: string;
  name: string;
  price: number;
  quotaVisits: number;
  validityDays: number;
  branchName: string;
}

interface CustPkgRow {
  id: string;
  customerId: string;
  customerName: string;
  packageName: string;
  branchName: string;
  remainingVisits: number;
  expiresAt: string;
  status: string;
}

interface CustomerOption {
  id: string;
  name: string;
  phone: string | null;
}

export function PackagesPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const activeBranchId = useAuthStore((s) => s.session?.activeBranchId) ?? me.branches[0]?.id ?? '';
  const canPackages = me.subscription.features.packages_branch;
  const canManagePackages =
    me.user.baseRole === 'owner' || me.user.baseRole === 'branch_manager';

  // Create Package Sheet state
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [price, setPrice] = useState<number>(150_000);
  const [quotaVisits, setQuotaVisits] = useState<number>(4);
  const [validityDays, setValidityDays] = useState<number>(120);
  const [crossBranch, setCrossBranch] = useState(false);

  // Sell Package Sheet state
  const [sellOpen, setSellOpen] = useState(false);
  const [sellPackageId, setSellPackageId] = useState('');
  const [sellCustomerId, setSellCustomerId] = useState('');
  const [sellCustomerSearch, setSellCustomerSearch] = useState('');
  const [sellPaymentMethod, setSellPaymentMethod] = useState<PosPaymentMethod>('cash');

  // Active member search & redeem state
  const [memberSearch, setMemberSearch] = useState('');
  const [redeemingId, setRedeemingId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['packages', activeBranchId],
    queryFn: () =>
      apiFetch<{ packages: PkgRow[]; customerPackages: CustPkgRow[] }>(
        `/api/v1/packages${activeBranchId ? `?branchId=${activeBranchId}` : ''}`,
      ),
    enabled: canPackages,
  });

  const customersQuery = useQuery({
    queryKey: ['customers', activeBranchId],
    queryFn: () =>
      apiFetch<{ customers: CustomerOption[] }>(
        `/api/v1/customers${activeBranchId ? `?branchId=${activeBranchId}` : ''}`,
      ),
    enabled: canPackages,
  });

  const allCustomers = customersQuery.data?.customers ?? [];
  const phoneByCustomerId = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of allCustomers) {
      if (c.phone) map.set(c.id, c.phone);
    }
    return map;
  }, [allCustomers]);

  const selectedSellCustomer = useMemo(
    () => allCustomers.find((c) => c.id === sellCustomerId) ?? null,
    [allCustomers, sellCustomerId],
  );

  const filteredSellCustomers = useMemo(() => {
    const q = sellCustomerSearch.trim().toLowerCase();
    if (!q) return allCustomers.slice(0, 20);
    return allCustomers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.phone ?? '').toLowerCase().includes(q),
      )
      .slice(0, 20);
  }, [allCustomers, sellCustomerSearch]);

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/packages', {
        method: 'POST',
        body: JSON.stringify({
          branchId: crossBranch ? null : activeBranchId,
          name: name.trim(),
          price,
          quotaVisits: Math.max(1, quotaVisits || 1),
          validityDays: Math.min(730, Math.max(7, validityDays || 90)),
        }),
      }),
    onSuccess: () => {
      setName('');
      setPrice(150_000);
      setQuotaVisits(4);
      setValidityDays(120);
      setCrossBranch(false);
      setCreateOpen(false);
      queryClient.invalidateQueries({ queryKey: ['packages'] });
      showToast('Paket bundling baru berhasil dibuat.', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal membuat paket.', 'error');
    },
  });

  const sellMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/packages/sell', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId,
          customerId: sellCustomerId,
          packageId: sellPackageId,
          paymentMethod: sellPaymentMethod,
        }),
      }),
    onSuccess: () => {
      setSellCustomerId('');
      setSellCustomerSearch('');
      setSellPackageId('');
      setSellPaymentMethod('cash');
      setSellOpen(false);
      queryClient.invalidateQueries({ queryKey: ['packages'] });
      showToast('Paket bundling berhasil diaktifkan untuk pelanggan!', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal menjual paket.', 'error');
    },
  });

  const redeemMutation = useMutation({
    mutationFn: (cpId: string) =>
      apiFetch(`/api/v1/packages/customer/${cpId}/redeem`, { method: 'POST' }),
    onMutate: (cpId) => setRedeemingId(cpId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['packages'] });
      showToast('1x kuota kunjungan berhasil diredeem!', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal redeem paket.', 'error');
    },
    onSettled: () => setRedeemingId(null),
  });

  const packages = query.data?.packages ?? [];
  const customerPackages = query.data?.customerPackages ?? [];

  const filteredMemberPackages = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return customerPackages;
    return customerPackages.filter((cp) => {
      const phone = phoneByCustomerId.get(cp.customerId) ?? '';
      return (
        cp.customerName.toLowerCase().includes(q) ||
        phone.toLowerCase().includes(q) ||
        cp.packageName.toLowerCase().includes(q)
      );
    });
  }, [customerPackages, memberSearch, phoneByCustomerId]);

  if (!canPackages) {
    return (
      <PlanGateCard
        title="Paket Bundling & Membership"
        planName="Bisnis"
        description="Tingkatkan retensi pelanggan dengan menjual paket kuota kunjungan hemat (mis. 4x potong bayar 3x)."
        benefits={[
          'Buat katalog paket kunjungan dengan kuota & masa berlaku fleksibel',
          'Redeem 1x kunjungan langsung oleh Kasir dalam 1 ketukan',
          'Dukungan paket lintas semua cabang di paket Enterprise',
        ]}
        isOwner={me.user.baseRole === 'owner'}
      />
    );
  }

  function openSellSheet(preselectedPkgId = '') {
    setSellPackageId(preselectedPkgId || packages[0]?.id || '');
    setSellOpen(true);
  }

  async function handleConfirmRedeem(cp: CustPkgRow) {
    const ok = await confirmDialog({
      title: 'Redeem 1x Kunjungan Paket?',
      message: 'Kuota paket pelanggan akan dikurangi 1 kunjungan.',
      details: [
        { label: 'Pelanggan', value: cp.customerName },
        { label: 'Paket', value: cp.packageName },
        { label: 'Sisa Kuota Setelah Redeem', value: `${Math.max(0, cp.remainingVisits - 1)}x kunjungan` },
      ],
      confirmLabel: 'Ya, Redeem 1x',
      tone: 'brand',
    });
    if (!ok) return;
    redeemMutation.mutate(cp.id);
  }

  return (
    <div className="space-y-5">
      <PageActions
        actions={
          <>
            {packages.length > 0 && (
              <Button
                size="md"
                variant="secondary"
                leftIcon={<Gift className="h-4 w-4 text-amber-400" />}
                onClick={() => openSellSheet()}
              >
                Jual Paket
              </Button>
            )}
            {canManagePackages && (
              <Button
                size="md"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => setCreateOpen(true)}
              >
                + Buat Paket
              </Button>
            )}
          </>
        }
      >
        <p className="text-xs text-muted">
          {packages.length} katalog paket · {customerPackages.length} member terdaftar
        </p>
      </PageActions>

      {query.isLoading ? (
        <ListSkeleton rows={4} />
      ) : query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : (
        <>
          {/* Katalog Paket Bundling */}
          <section className="space-y-2.5">
            <SectionTitle>Katalog Paket Bundling</SectionTitle>
            {packages.length === 0 ? (
              <EmptyState
                icon={<Package className="h-6 w-6" />}
                title="Belum ada katalog paket"
                description={
                  canManagePackages
                    ? 'Buat paket bundling pertama Anda (contoh: Hemat 4x Cukur) untuk mulai dijual ke pelanggan.'
                    : 'Hubungi Pemilik atau Kepala Cabang untuk menambahkan katalog paket bundling.'
                }
                action={
                  canManagePackages ? (
                    <Button
                      size="sm"
                      leftIcon={<Plus className="h-4 w-4" />}
                      onClick={() => setCreateOpen(true)}
                    >
                      + Buat Paket Pertama
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {packages.map((pkg) => (
                  <Card key={pkg.id} className="flex flex-col justify-between gap-3 p-4">
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-bold text-brand-900">{pkg.name}</h3>
                        <Badge tone="brand">{pkg.quotaVisits}x</Badge>
                      </div>
                      <p className="text-lg font-extrabold tabular-nums text-brand-900">
                        {formatRupiah(pkg.price)}
                      </p>
                      <p className="text-xs text-muted">
                        Berlaku {pkg.validityDays} hari · {pkg.branchName}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      fullWidth
                      leftIcon={<Gift className="h-3.5 w-3.5 text-amber-400" />}
                      onClick={() => openSellSheet(pkg.id)}
                    >
                      Jual Paket Ini
                    </Button>
                  </Card>
                ))}
              </div>
            )}
          </section>

          {/* Paket Aktif Member */}
          <section className="space-y-2.5">
            <SectionTitle>Member & Kuota Paket Pelanggan</SectionTitle>

            <SearchInput
              value={memberSearch}
              onChange={setMemberSearch}
              placeholder="Cari nama atau no. HP pelanggan member…"
            />

            {filteredMemberPackages.length === 0 ? (
              <EmptyState
                icon={<Gift className="h-6 w-6" />}
                title={
                  memberSearch.trim()
                    ? 'Member paket tidak ditemukan'
                    : 'Belum ada pelanggan pemilik paket'
                }
                description={
                  memberSearch.trim()
                    ? 'Coba periksa kembali nama atau nomor telepon pelanggan.'
                    : 'Pelanggan yang membeli paket bundling akan tampil di daftar ini untuk diredeem.'
                }
              />
            ) : (
              <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
                {filteredMemberPackages.map((cp) => {
                  const phone = phoneByCustomerId.get(cp.customerId);
                  const isRedeeming = redeemMutation.isPending && redeemingId === cp.id;
                  const canRedeem = cp.status === 'active' && cp.remainingVisits > 0;

                  return (
                    <div
                      key={cp.id}
                      className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-bold text-brand-900">
                            {cp.customerName}
                          </span>
                          {phone && <Badge tone="neutral">{formatPhoneDisplay(phone)}</Badge>}
                          <Badge tone={canRedeem ? 'success' : 'neutral'}>
                            Sisa {cp.remainingVisits}x
                          </Badge>
                          <Badge tone="brand">{cp.branchName}</Badge>
                        </div>
                        <p className="text-xs text-muted">
                          {cp.packageName} · Berlaku s/d {formatDateId(cp.expiresAt)}
                        </p>
                      </div>

                      {canRedeem && (
                        <Button
                          size="sm"
                          variant="success"
                          className="shrink-0"
                          loading={isRedeeming}
                          disabled={isRedeeming}
                          leftIcon={<CheckCircle2 className="h-4 w-4" />}
                          onClick={() => void handleConfirmRedeem(cp)}
                        >
                          Redeem 1x Kunjungan
                        </Button>
                      )}
                    </div>
                  );
                })}
              </Card>
            )}
          </section>
        </>
      )}

      {/* Create Package BottomSheet (Owner / Branch Manager only) */}
      {canManagePackages && (
        <BottomSheet
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          title="Buat Paket Bundling Baru"
          description="Atur harga bundling, kuota kunjungan, dan masa berlaku."
          footer={
            <Button
              fullWidth
              size="lg"
              leftIcon={<Plus className="h-4 w-4" />}
              disabled={name.trim().length < 2 || quotaVisits < 1 || validityDays < 7}
              loading={createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              Simpan Paket Bundling
            </Button>
          }
        >
          <div className="space-y-3.5">
            <Input
              label="Nama Paket"
              placeholder="Contoh: Paket Hemat 4x Potong"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
            <CurrencyInput
              label="Harga Paket"
              value={price}
              onChange={setPrice}
              size="lg"
            />
            <div className="grid grid-cols-2 gap-3">
              <CurrencyInput
                label="Kuota Kunjungan"
                value={quotaVisits}
                onChange={setQuotaVisits}
                noPrefix
                suffix="x"
                max={100}
              />
              <CurrencyInput
                label="Masa Berlaku"
                value={validityDays}
                onChange={setValidityDays}
                noPrefix
                suffix="hari"
                max={730}
                hint="Minimal 7 hari"
              />
            </div>

            {me.subscription.features.cross_branch_packages && (
              <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5 rounded-xl border border-stone-200 bg-canvas px-3 py-2 text-xs font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={crossBranch}
                  onChange={(e) => setCrossBranch(e.target.checked)}
                  className="h-4 w-4 rounded border-stone-300 text-brand-600"
                />
                Berlaku Lintas Semua Cabang (Enterprise)
              </label>
            )}
          </div>
        </BottomSheet>
      )}

      {/* Sell Package BottomSheet */}
      <BottomSheet
        open={sellOpen}
        onClose={() => setSellOpen(false)}
        title="Jual Paket ke Pelanggan"
        description="Pilih paket dan cari nama atau nomor HP pelanggan."
        footer={
          <Button
            fullWidth
            size="lg"
            variant="secondary"
            leftIcon={<Gift className="h-4 w-4 text-amber-400" />}
            disabled={!sellCustomerId || !sellPackageId}
            loading={sellMutation.isPending}
            onClick={() => sellMutation.mutate()}
          >
            Aktifkan Paket Pelanggan
          </Button>
        }
      >
        <div className="space-y-4">
          <Select
            label="Pilih Paket Bundling"
            value={sellPackageId}
            onChange={(e) => setSellPackageId(e.target.value)}
          >
            <option value="">-- Pilih Paket --</option>
            {packages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.quotaVisits}x — {formatRupiah(p.price)})
              </option>
            ))}
          </Select>

          <div className="space-y-2">
            <span className="block text-sm font-medium text-ink">Pelanggan</span>
            {selectedSellCustomer ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-brand-300 bg-brand-50/70 px-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <UserCheck className="h-4 w-4 shrink-0 text-brand-700" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-brand-900">
                      {selectedSellCustomer.name}
                    </p>
                    <p className="truncate text-xs text-muted">
                      {formatPhoneDisplay(selectedSellCustomer.phone)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Ganti pelanggan"
                  onClick={() => {
                    setSellCustomerId('');
                    setSellCustomerSearch('');
                  }}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-white hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                  <input
                    type="text"
                    placeholder="Ketik nama atau nomor HP pelanggan…"
                    value={sellCustomerSearch}
                    onChange={(e) => setSellCustomerSearch(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white pl-9 pr-9 text-base text-ink placeholder:text-stone-400 focus:border-brand-600 focus:outline-none sm:text-sm"
                  />
                  {sellCustomerSearch && (
                    <button
                      type="button"
                      aria-label="Bersihkan pencarian"
                      onClick={() => setSellCustomerSearch('')}
                      className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:bg-stone-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="max-h-48 divide-y divide-stone-100 overflow-y-auto rounded-xl border border-stone-200 bg-white">
                  {filteredSellCustomers.length === 0 ? (
                    <p className="px-3 py-3 text-xs text-muted">
                      Pelanggan tidak ditemukan. Tambahkan terlebih dahulu di menu Pelanggan.
                    </p>
                  ) : (
                    filteredSellCustomers.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSellCustomerId(c.id)}
                        className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-stone-50"
                      >
                        <span className="truncate text-sm font-semibold text-brand-900">
                          {c.name}
                        </span>
                        <span className="shrink-0 text-xs text-muted">
                          {formatPhoneDisplay(c.phone)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <Select
            label="Metode Pembayaran"
            value={sellPaymentMethod}
            onChange={(e) => setSellPaymentMethod(e.target.value as PosPaymentMethod)}
          >
            <option value="cash">Tunai</option>
            <option value="qris">QRIS</option>
            <option value="transfer">Transfer Bank</option>
          </Select>
        </div>
      </BottomSheet>
    </div>
  );
}
