import { buildWhatsAppUrl, formatRupiah } from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  ChevronRight,
  Gift,
  MessageCircle,
  Plus,
  Settings2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { type ChangeEvent, type FormEvent, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { Input } from '@/components/ui/Input';
import { BottomSheet, Modal } from '@/components/ui/Modal';
import { SearchInput } from '@/components/ui/SearchInput';
import { Select, Textarea } from '@/components/ui/Select';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/StateViews';
import {
  DEFAULT_LOYALTY_SETTINGS_CLIENT,
  type LoyaltyRewardType,
  type LoyaltySettings,
  buildCustomerFollowUpMessage,
  formatLoyaltyRewardLabel,
  getDaysSince,
} from '@/features/customers/loyaltyHelpers';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { formatDateId } from '@/lib/date';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { type MeResponse, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';

interface CustomerRow {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  visitCount: number;
  totalSpent: number;
  stampBalance: number;
  totalRedeemedStamps: number;
  lastVisitAt: string | null;
  followupWhatsappUrl: string | null;
}

type SortBy = 'last_visit' | 'total_spent' | 'name';
type LoyaltyFilter = 'all' | 'ready' | 'has_points';

export function CustomersPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const activeBranchId = useAuthStore((s) => s.session?.activeBranchId) ?? me.branches[0]?.id ?? '';
  const isMgmt = me.user.baseRole === 'owner' || me.user.baseRole === 'branch_manager';

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search.trim(), 250);
  const [sortBy, setSortBy] = useState<SortBy>('last_visit');
  const [inactiveFilter, setInactiveFilter] = useState(false);
  const [loyaltyFilter, setLoyaltyFilter] = useState<LoyaltyFilter>('all');

  // Tambah Pelanggan BottomSheet
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');

  // Import CSV Modal
  const [importOpen, setImportOpen] = useState(false);

  // Pengaturan Kartu Member / Stamp Loyalitas BottomSheet
  const [loyaltySheetOpen, setLoyaltySheetOpen] = useState(false);
  const [loyaltyEnabled, setLoyaltyEnabled] = useState(true);
  const [loyaltyTargetStamps, setLoyaltyTargetStamps] = useState('5');
  const [loyaltyRewardType, setLoyaltyRewardType] = useState<LoyaltyRewardType>('discount_percent');
  const [loyaltyRewardValue, setLoyaltyRewardValue] = useState(100);
  const [loyaltyMinTransaction, setLoyaltyMinTransaction] = useState(0);
  const [followupTemplate, setFollowupTemplate] = useState(
    DEFAULT_LOYALTY_SETTINGS_CLIENT.followupTemplate,
  );

  // Quick Follow-up WhatsApp Modal (identik dengan barber-suite-final)
  const [waCustomer, setWaCustomer] = useState<CustomerRow | null>(null);
  const [waIncludeLoyalty, setWaIncludeLoyalty] = useState(true);
  const [waMessage, setWaMessage] = useState('');

  const query = useQuery({
    queryKey: ['customers', activeBranchId, debouncedSearch, inactiveFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (activeBranchId) params.set('branchId', activeBranchId);
      if (debouncedSearch) params.set('q', debouncedSearch);
      if (inactiveFilter) params.set('inactiveDays', '30');
      return apiFetch<{
        customers: CustomerRow[];
        sharedAcrossBranches: boolean;
        loyaltySettings?: LoyaltySettings;
      }>(`/api/v1/customers?${params.toString()}`);
    },
  });

  const loyalty: LoyaltySettings = query.data?.loyaltySettings ?? DEFAULT_LOYALTY_SETTINGS_CLIENT;
  const customers = query.data?.customers ?? [];

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/customers', {
        method: 'POST',
        body: JSON.stringify({
          originBranchId: activeBranchId || null,
          name: name.trim(),
          phone: phone.trim() || null,
          notes: notes.trim() || null,
        }),
      }),
    onSuccess: () => {
      setName('');
      setPhone('');
      setNotes('');
      setAddOpen(false);
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      showToast('Pelanggan berhasil ditambahkan.', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal menambah pelanggan.', 'error');
    },
  });

  const saveLoyaltyMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ loyaltySettings: LoyaltySettings }>('/api/v1/customers/loyalty-settings', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: loyaltyEnabled,
          targetStamps: Math.max(1, Math.min(30, Math.round(Number(loyaltyTargetStamps) || 5))),
          rewardType: loyaltyRewardType,
          rewardValue:
            loyaltyRewardType === 'discount_percent'
              ? Math.max(1, Math.min(100, Math.round(loyaltyRewardValue || 100)))
              : Math.max(0, Math.round(loyaltyRewardValue || 0)),
          minTransaction: Math.max(0, Math.round(loyaltyMinTransaction || 0)),
          followupTemplate: followupTemplate.trim() || undefined,
        }),
      }),
    onSuccess: (res) => {
      setLoyaltySheetOpen(false);
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      showToast(
        res.loyaltySettings.enabled
          ? 'Kartu Member & Stamp Loyalitas diaktifkan.'
          : 'Pengaturan Kartu Member disimpan (Nonaktif).',
        'success',
      );
    },
    onError: (err) => {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Gagal menyimpan pengaturan loyalitas.',
        'error',
      );
    },
  });

  const bulkImportMutation = useMutation({
    mutationFn: (rows: Array<{ name: string; phone?: string | null; notes?: string | null }>) =>
      apiFetch<{ imported: number; skippedDuplicates: number }>('/api/v1/customers/import', {
        method: 'POST',
        body: JSON.stringify({ branchId: activeBranchId || null, customers: rows }),
      }),
    onSuccess: (data) => {
      setImportOpen(false);
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      showToast(
        `Import selesai: ${data.imported} pelanggan baru, ${data.skippedDuplicates} duplikat dilewati.`,
        'success',
      );
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Import CSV gagal.', 'error');
    },
  });

  function handleCsvFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result);
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const rows = lines
        .slice(1)
        .map((line) => {
          const [colName, colPhone, colNotes] = line.split(/[,;]/).map((c) => c.trim());
          return {
            name: colName ?? '',
            phone: colPhone || null,
            notes: colNotes || null,
          };
        })
        .filter((r) => r.name.length >= 2);
      if (rows.length === 0) {
        showToast('CSV kosong atau tidak valid (gunakan kolom: nama,hp,catatan).', 'error');
        return;
      }
      bulkImportMutation.mutate(rows);
    };
    reader.readAsText(file);
  }

  function openLoyaltySettings() {
    setLoyaltyEnabled(loyalty.enabled);
    setLoyaltyTargetStamps(String(loyalty.targetStamps));
    setLoyaltyRewardType(loyalty.rewardType);
    setLoyaltyRewardValue(loyalty.rewardValue);
    setLoyaltyMinTransaction(loyalty.minTransaction);
    setFollowupTemplate(loyalty.followupTemplate);
    setLoyaltySheetOpen(true);
  }

  function openQuickFollowUp(c: CustomerRow) {
    const defaultInclude = loyalty.enabled;
    setWaCustomer(c);
    setWaIncludeLoyalty(defaultInclude);
    setWaMessage(
      buildCustomerFollowUpMessage({
        template: loyalty.followupTemplate,
        customerName: c.name,
        lastVisitAt: c.lastVisitAt,
        shopName: me.tenant.name,
        includeLoyalty: defaultInclude,
        stampBalance: c.stampBalance ?? 0,
        loyalty,
      }),
    );
  }

  function handleToggleWaLoyalty(checked: boolean) {
    setWaIncludeLoyalty(checked);
    if (!waCustomer) return;
    setWaMessage(
      buildCustomerFollowUpMessage({
        template: loyalty.followupTemplate,
        customerName: waCustomer.name,
        lastVisitAt: waCustomer.lastVisitAt,
        shopName: me.tenant.name,
        includeLoyalty: checked,
        stampBalance: waCustomer.stampBalance ?? 0,
        loyalty,
      }),
    );
  }

  const readyToRedeemCount = useMemo(
    () => customers.filter((c) => (c.stampBalance ?? 0) >= loyalty.targetStamps).length,
    [customers, loyalty.targetStamps],
  );

  const displayedCustomers = useMemo(() => {
    let list = [...customers];
    if (loyaltyFilter === 'ready') {
      list = list.filter((c) => (c.stampBalance ?? 0) >= loyalty.targetStamps);
    } else if (loyaltyFilter === 'has_points') {
      list = list.filter((c) => (c.stampBalance ?? 0) > 0);
    }

    list.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name, 'id');
      if (sortBy === 'total_spent') return (b.totalSpent ?? 0) - (a.totalSpent ?? 0);
      const tA = a.lastVisitAt ? new Date(a.lastVisitAt).getTime() : 0;
      const tB = b.lastVisitAt ? new Date(b.lastVisitAt).getTime() : 0;
      return tB - tA;
    });
    return list;
  }, [customers, loyaltyFilter, loyalty.targetStamps, sortBy]);

  const rewardLabel = formatLoyaltyRewardLabel(loyalty.rewardType, loyalty.rewardValue);

  function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      showToast('Nama pelanggan minimal 2 karakter.', 'error');
      return;
    }
    createMutation.mutate();
  }

  function handleSaveLoyalty(e: FormEvent) {
    e.preventDefault();
    saveLoyaltyMutation.mutate();
  }

  return (
    <div className="space-y-3.5">
      {/* Top Action Bar (Import & Tambah — selaras barber-suite-final) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted">
          {customers.length} pelanggan
          {query.data?.sharedAcrossBranches ? ' · Terintegrasi semua cabang' : ''}
        </p>
        <div className="flex items-center gap-2">
          {isMgmt && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Upload className="h-4 w-4" />}
              onClick={() => setImportOpen(true)}
            >
              Import
            </Button>
          )}
          <Button
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setAddOpen(true)}
          >
            Tambah
          </Button>
        </div>
      </div>

      {/* Kartu Member & Stamp Loyalitas Control Card (Owner / Kepala Cabang) */}
      {isMgmt && (
        <Card className="flex flex-col gap-3 border-amber-200 bg-gradient-to-r from-amber-50/80 to-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3 sm:items-center">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-900 text-amber-400">
              <Award className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="text-sm font-bold text-brand-900">
                  Kartu Member & Stamp Loyalitas
                </p>
                <Badge tone={loyalty.enabled ? 'success' : 'neutral'}>
                  {loyalty.enabled ? 'Aktif' : 'Nonaktif'}
                </Badge>
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-muted">
                {loyalty.enabled
                  ? `${loyalty.targetStamps} poin → ${rewardLabel}${
                      loyalty.minTransaction > 0
                        ? ` · min. ${formatRupiah(loyalty.minTransaction)}`
                        : ''
                    }${readyToRedeemCount > 0 ? ` · ${readyToRedeemCount} siap tukar` : ''}`
                  : 'Aktifkan untuk memberi poin tiap kunjungan & kirim pengingat follow-up WA.'}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={openLoyaltySettings}
            className="w-full shrink-0 sm:w-auto"
            leftIcon={<Settings2 className="h-4 w-4" />}
          >
            Atur
          </Button>
        </Card>
      )}

      {/* Search + Sort Row (identik barber-suite-final) */}
      <div className="flex flex-col gap-2.5 sm:flex-row">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Cari nama atau nomor WhatsApp..."
          className="flex-1"
        />
        <div className="sm:w-52">
          <Select
            aria-label="Urutkan pelanggan"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortBy)}
          >
            <option value="last_visit">Terakhir Berkunjung</option>
            <option value="total_spent">Total Belanja</option>
            <option value="name">Nama (A–Z)</option>
          </Select>
        </div>
      </div>

      {/* Filter Pills (identik barber-suite-final) */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setInactiveFilter((v) => !v)}
          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 py-1 text-xs font-semibold transition ${
            inactiveFilter
              ? 'border-brand-600 bg-brand-50 text-brand-800'
              : 'border-stone-300 bg-white text-muted hover:text-ink'
          }`}
        >
          <span>Belum berkunjung &gt; 30 hari</span>
        </button>

        {loyalty.enabled && (
          <>
            <button
              type="button"
              onClick={() => setLoyaltyFilter((v) => (v === 'ready' ? 'all' : 'ready'))}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 py-1 text-xs font-semibold transition ${
                loyaltyFilter === 'ready'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                  : 'border-stone-300 bg-white text-muted hover:text-ink'
              }`}
            >
              <Gift className="h-3.5 w-3.5" />
              Siap Tukar Hadiah{readyToRedeemCount > 0 ? ` (${readyToRedeemCount})` : ''}
            </button>

            <button
              type="button"
              onClick={() => setLoyaltyFilter((v) => (v === 'has_points' ? 'all' : 'has_points'))}
              className={`inline-flex min-h-[40px] items-center rounded-full border px-3.5 py-1 text-xs font-semibold transition ${
                loyaltyFilter === 'has_points'
                  ? 'border-amber-600 bg-amber-50 text-amber-800'
                  : 'border-stone-300 bg-white text-muted hover:text-ink'
              }`}
            >
              Punya Poin Member
            </button>
          </>
        )}
      </div>

      {/* Customer List */}
      {query.isLoading && <ListSkeleton rows={5} />}
      {query.isError && (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      )}

      {!query.isLoading && !query.isError && displayedCustomers.length === 0 && (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title={
            search.trim()
              ? 'Pelanggan tidak ditemukan'
              : loyaltyFilter === 'ready'
                ? 'Belum ada pelanggan siap tukar hadiah'
                : loyaltyFilter === 'has_points'
                  ? 'Belum ada pelanggan dengan poin loyalitas'
                  : inactiveFilter
                    ? 'Semua pelanggan masih aktif berkunjung'
                    : 'Belum ada pelanggan'
          }
          description={
            search.trim()
              ? `Tidak ada pelanggan yang cocok dengan "${search.trim()}".`
              : loyaltyFilter !== 'all'
                ? 'Poin pelanggan akan otomatis bertambah setelah menyelesaikan transaksi di Kasir.'
                : inactiveFilter
                  ? 'Tidak ada pelanggan yang belum berkunjung lebih dari 30 hari.'
                  : 'Pelanggan akan otomatis tercatat saat transaksi disimpan di Kasir.'
          }
          action={
            !search.trim() && !inactiveFilter && loyaltyFilter === 'all' ? (
              <Button onClick={() => setAddOpen(true)} leftIcon={<UserPlus className="h-4 w-4" />}>
                Tambah Pelanggan
              </Button>
            ) : undefined
          }
        />
      )}

      {!query.isLoading && !query.isError && displayedCustomers.length > 0 && (
        <div className="space-y-2.5">
          {displayedCustomers.map((c) => {
            const daysAgo = getDaysSince(c.lastVisitAt);
            const stamps = c.stampBalance ?? 0;
            const isReadyRedeem = loyalty.enabled && stamps >= loyalty.targetStamps;
            const showStamps = loyalty.enabled || stamps > 0;

            return (
              <div
                key={c.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-stone-200/80 bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(17,24,39,0.03)] transition hover:border-brand-300 sm:px-4 sm:py-3.5"
              >
                <Link to={`/customers/${c.id}`} className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-sm font-bold text-brand-900">{c.name}</p>
                    {showStamps && (
                      <Badge tone={isReadyRedeem ? 'success' : 'brand'}>
                        {isReadyRedeem
                          ? `🎁 ${stamps}/${loyalty.targetStamps} Siap Tukar`
                          : `⭐ ${stamps}/${loyalty.targetStamps} poin`}
                      </Badge>
                    )}
                    {daysAgo !== null && daysAgo > 30 && (
                      <Badge tone="warning">{daysAgo} hari lalu</Badge>
                    )}
                  </div>
                  <p className="truncate text-xs text-muted">
                    {c.phone || 'Tanpa WhatsApp'} · {c.visitCount} kunjungan
                    {c.lastVisitAt ? ` · ${formatDateId(c.lastVisitAt)}` : ''}
                  </p>
                </Link>

                <div className="flex shrink-0 items-center gap-1.5">
                  {c.phone && (
                    <button
                      type="button"
                      onClick={() => openQuickFollowUp(c)}
                      aria-label={`Follow-up WhatsApp ${c.name}`}
                      title="Follow-up WhatsApp & info poin loyalitas"
                      className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 transition hover:bg-emerald-100 active:scale-95"
                    >
                      <MessageCircle className="h-4 w-4" />
                    </button>
                  )}
                  <Link
                    to={`/customers/${c.id}`}
                    className="flex min-h-[40px] items-center gap-1 pl-0.5"
                    aria-label={`Detail ${c.name}`}
                  >
                    {isMgmt && (
                      <span className="tabular-nums text-xs font-bold text-brand-900 sm:text-sm">
                        {formatRupiah(c.totalSpent)}
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 text-stone-400" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* BottomSheet Tambah Pelanggan */}
      <BottomSheet open={addOpen} onClose={() => setAddOpen(false)} title="Tambah Pelanggan">
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <Input
            label="Nama Pelanggan *"
            placeholder="Mis. Andi Pratama"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <Input
            label="Nomor WhatsApp (Opsional)"
            type="tel"
            inputMode="tel"
            placeholder="081234567890"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <Textarea
            label="Catatan Khusus (Opsional)"
            placeholder="Mis. Suka fade tipis, alergi pomade tertentu"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
          />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Batal
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Simpan
            </Button>
          </div>
        </form>
      </BottomSheet>

      {/* BottomSheet Pengaturan Kartu Member & Stamp Loyalitas (identik barber-suite-final) */}
      <BottomSheet
        open={loyaltySheetOpen}
        onClose={() => setLoyaltySheetOpen(false)}
        title="Pengaturan Kartu Member & Loyalitas"
      >
        <form onSubmit={handleSaveLoyalty} className="space-y-4">
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3.5">
            <div>
              <p className="text-sm font-bold text-brand-900">Aktifkan Stamp / Poin Loyalitas</p>
              <p className="text-xs text-muted">
                Otomatis tambah +1 poin tiap kunjungan & tampilkan di follow-up WA.
              </p>
            </div>
            <input
              type="checkbox"
              checked={loyaltyEnabled}
              onChange={(e) => setLoyaltyEnabled(e.target.checked)}
              className="h-5 w-5 rounded border-stone-300 text-brand-600 focus:ring-brand-600"
            />
          </label>

          {loyaltyEnabled && (
            <div className="space-y-3">
              <Input
                label="Target Poin / Stempel per Hadiah"
                type="number"
                inputMode="numeric"
                min={1}
                max={30}
                value={loyaltyTargetStamps}
                onChange={(e) => setLoyaltyTargetStamps(e.target.value)}
                hint="Contoh: 5 berarti 5× cukur dapat hadiah member."
              />
              <CurrencyInput
                label="Minimum Transaksi Dapat Poin (Rp)"
                value={loyaltyMinTransaction}
                onChange={setLoyaltyMinTransaction}
                hint="0 = semua transaksi pelanggan mendapat +1 poin."
              />
              <Select
                label="Jenis Hadiah Member"
                value={loyaltyRewardType}
                onChange={(e) => {
                  const next = e.target.value as LoyaltyRewardType;
                  setLoyaltyRewardType(next);
                  if (next === 'discount_percent' && loyaltyRewardValue > 100) {
                    setLoyaltyRewardValue(100);
                  } else if (next === 'discount_amount' && loyaltyRewardValue <= 100) {
                    setLoyaltyRewardValue(25000);
                  }
                }}
              >
                <option value="discount_percent">Diskon Persen (% — 100% = Gratis)</option>
                <option value="discount_amount">Potongan Nominal (Rp)</option>
              </Select>

              {loyaltyRewardType === 'discount_percent' ? (
                <CurrencyInput
                  label="Nilai Diskon (%)"
                  noPrefix
                  suffix="%"
                  max={100}
                  value={loyaltyRewardValue}
                  onChange={setLoyaltyRewardValue}
                  hint="100 berarti gratis 1× transaksi layanan."
                />
              ) : (
                <CurrencyInput
                  label="Nilai Potongan (Rp)"
                  value={loyaltyRewardValue}
                  onChange={setLoyaltyRewardValue}
                  hint="Contoh: 25.000 untuk potongan Rp 25.000."
                />
              )}

              <Textarea
                label="Template Pesan Follow-up WhatsApp"
                value={followupTemplate}
                onChange={(e) => setFollowupTemplate(e.target.value)}
                rows={3}
                hint="Variabel tersedia: {nama}, {toko}, {minggu}, {poin}, {target}, {sisa}, {hadiah}"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button variant="outline" onClick={() => setLoyaltySheetOpen(false)}>
              Batal
            </Button>
            <Button type="submit" loading={saveLoyaltyMutation.isPending}>
              Simpan Pengaturan
            </Button>
          </div>
        </form>
      </BottomSheet>

      {/* Modal Quick Follow-up WhatsApp (identik barber-suite-final) */}
      <Modal
        open={Boolean(waCustomer)}
        onClose={() => setWaCustomer(null)}
        title={`Follow-up ${waCustomer?.name ?? 'Pelanggan'}`}
      >
        {waCustomer && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs">
              <span className="font-semibold text-amber-900">
                Poin Loyalitas: {waCustomer.stampBalance ?? 0} / {loyalty.targetStamps}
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
              <Button variant="outline" onClick={() => setWaCustomer(null)}>
                Batal
              </Button>
              {waCustomer.phone && (
                <a
                  href={buildWhatsAppUrl(waCustomer.phone, waMessage)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setWaCustomer(null)}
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

      {/* Modal Import CSV Pelanggan */}
      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Import Pelanggan (CSV)">
        <div className="space-y-4">
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs text-muted space-y-1">
            <p className="font-semibold text-brand-900">Format file CSV:</p>
            <p>Baris pertama sebagai header, lalu data dengan pemisah koma atau titik koma:</p>
            <pre className="mt-1 rounded-lg bg-white p-2 font-mono text-[11px] text-ink">
              {`nama,hp,catatan\nAndi Pratama,081234567890,Suka fade tipis`}
            </pre>
            <p>Nomor HP yang sudah ada akan otomatis dilewati agar tidak duplikat.</p>
          </div>
          <label className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700">
            <Upload className="h-4 w-4" />
            <span>{bulkImportMutation.isPending ? 'Mengimpor...' : 'Pilih File CSV'}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              disabled={bulkImportMutation.isPending}
              onChange={handleCsvFile}
            />
          </label>
        </div>
      </Modal>
    </div>
  );
}
