import { type ThermalReceiptData, formatRupiah } from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Calendar, Printer, Receipt } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FilterChips } from '@/components/ui/FilterChips';
import { SearchInput } from '@/components/ui/SearchInput';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/StateViews';
import { ReceiptPrintModal } from '@/features/receipt/ReceiptPrintModal';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { formatDateTimeId, getLocalTodayIso } from '@/lib/date';
import { paymentMethodLabel, trxStatus } from '@/lib/labels';
import { type MeResponse, useAuthStore } from '@/stores/authStore';
import { promptDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';

interface TrxRow {
  id: string;
  trxNumber: string;
  trxDate: string;
  createdAt: string;
  customerName: string;
  barberName: string;
  cashierName: string;
  total: number;
  discountAmount: number;
  paymentMethod: string;
  status: 'completed' | 'void';
  voidReason: string | null;
  items: Array<{ id: string; itemName: string; qty: number; lineTotal: number }>;
}

interface ReceiptDetail {
  receipt: ThermalReceiptData;
  branchLogoPath: string | null;
  whatsappReceiptText: string;
  whatsappReceiptUrl: string | null;
}

type StatusFilter = 'all' | 'completed' | 'void';
type DateMode = 'all' | 'today' | 'custom';

const VOID_REASON_PRESETS = [
  'Salah pilih layanan',
  'Salah metode bayar',
  'Transaksi ganda',
  'Pelanggan batal',
];

export function TransactionsPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const [searchParams, setSearchParams] = useSearchParams();
  const activeBranchId = useAuthStore((s) => s.session?.activeBranchId) ?? me.branches[0]?.id ?? '';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [dateMode, setDateMode] = useState<DateMode>('all');
  const [customDate, setCustomDate] = useState(() => getLocalTodayIso());
  const [selectedReceipt, setSelectedReceipt] = useState<ReceiptDetail | null>(null);
  const [openingReceiptId, setOpeningReceiptId] = useState<string | null>(null);
  const [voidingId, setVoidingId] = useState<string | null>(null);

  const openedQueryTrxRef = useRef<string | null>(null);

  const effectiveDateParam =
    dateMode === 'today' ? getLocalTodayIso() : dateMode === 'custom' ? customDate : '';

  const query = useQuery({
    queryKey: ['transactions', activeBranchId, effectiveDateParam],
    queryFn: () => {
      const params = new URLSearchParams();
      if (activeBranchId) params.set('branchId', activeBranchId);
      if (effectiveDateParam) params.set('date', effectiveDateParam);
      const qs = params.toString();
      return apiFetch<{ transactions: TrxRow[] }>(
        `/api/v1/pos/transactions${qs ? `?${qs}` : ''}`,
      );
    },
  });

  const openReceipt = useCallback(
    async (trxId: string) => {
      setOpeningReceiptId(trxId);
      try {
        const detail = await apiFetch<ReceiptDetail>(`/api/v1/pos/transactions/${trxId}`);
        setSelectedReceipt(detail);
      } catch (err) {
        showToast(err instanceof ApiRequestError ? err.message : 'Gagal memuat struk.', 'error');
      } finally {
        setOpeningReceiptId(null);
      }
    },
    [showToast],
  );

  // Auto-open receipt when navigated from OverviewPage with ?trxId=...
  const trxIdParam = searchParams.get('trxId');
  useEffect(() => {
    if (!trxIdParam || openedQueryTrxRef.current === trxIdParam) return;
    openedQueryTrxRef.current = trxIdParam;
    const next = new URLSearchParams(searchParams);
    next.delete('trxId');
    setSearchParams(next, { replace: true });
    void openReceipt(trxIdParam);
  }, [trxIdParam, searchParams, setSearchParams, openReceipt]);

  const voidMutation = useMutation({
    mutationFn: ({ trxId, reason }: { trxId: string; reason: string }) =>
      apiFetch(`/api/v1/pos/transactions/${trxId}/void`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),
    onMutate: (vars) => setVoidingId(vars.trxId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['audit'] });
      showToast('Transaksi berhasil di-VOID dan tercatat di Audit Log.', 'info');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal void transaksi.', 'error');
    },
    onSettled: () => setVoidingId(null),
  });

  const requestVoidMutation = useMutation({
    mutationFn: ({ trxId, reason }: { trxId: string; reason: string }) =>
      apiFetch('/api/v1/approvals', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId,
          requestType: 'void_trx',
          entityType: 'transaction',
          entityId: trxId,
          reason,
        }),
      }),
    onMutate: (vars) => setVoidingId(vars.trxId),
    onSuccess: () => {
      showToast('Permintaan Void dikirim ke Owner/Kepala Cabang untuk di-ACC.', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal mengajukan void.', 'error');
    },
    onSettled: () => setVoidingId(null),
  });

  const canVoid = me.user.baseRole === 'owner' || me.user.baseRole === 'branch_manager';
  const canRequestVoid = !canVoid && me.subscription.features.in_app_approvals;

  const allTransactions = query.data?.transactions ?? [];
  const searchFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allTransactions;
    return allTransactions.filter(
      (t) =>
        t.trxNumber.toLowerCase().includes(q) ||
        t.customerName.toLowerCase().includes(q) ||
        t.barberName.toLowerCase().includes(q),
    );
  }, [allTransactions, search]);

  const completedCount = useMemo(
    () => searchFiltered.filter((t) => t.status === 'completed').length,
    [searchFiltered],
  );
  const voidCount = useMemo(
    () => searchFiltered.filter((t) => t.status === 'void').length,
    [searchFiltered],
  );

  const displayedTransactions = useMemo(() => {
    if (statusFilter === 'all') return searchFiltered;
    return searchFiltered.filter((t) => t.status === statusFilter);
  }, [searchFiltered, statusFilter]);

  async function handlePromptVoid(trx: TrxRow, isDirectVoid: boolean) {
    const reason = await promptDialog({
      title: isDirectVoid
        ? `Void Transaksi ${trx.trxNumber}?`
        : `Ajukan Void ${trx.trxNumber}?`,
      message: isDirectVoid
        ? `Transaksi senilai ${formatRupiah(trx.total)} akan dibatalkan, stok dikembalikan, dan dicatat permanen di Audit Log.`
        : `Permintaan void transaksi ${formatRupiah(trx.total)} akan dikirim ke Pemilik / Kepala Cabang.`,
      label: 'Alasan Void',
      placeholder: 'Tulis alasan pembatalan minimal 3 karakter…',
      minLength: 3,
      presets: VOID_REASON_PRESETS,
      confirmLabel: isDirectVoid ? 'Konfirmasi Void' : 'Kirim Pengajuan Void',
      tone: 'danger',
    });
    if (!reason) return;
    if (isDirectVoid) {
      voidMutation.mutate({ trxId: trx.id, reason });
    } else {
      requestVoidMutation.mutate({ trxId: trx.id, reason });
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Cari no. struk, pelanggan, atau barber…"
          className="flex-1"
        />

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-xl border border-stone-200 bg-white p-1">
            {(
              [
                { key: 'all', label: 'Semua Tanggal' },
                { key: 'today', label: 'Hari Ini' },
                { key: 'custom', label: 'Pilih Tanggal' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setDateMode(opt.key)}
                className={`min-h-[36px] rounded-lg px-2.5 text-xs font-semibold transition ${
                  dateMode === opt.key ? 'bg-brand-900 text-white' : 'text-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {dateMode === 'custom' && (
            <div className="relative">
              <Calendar className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                type="date"
                aria-label="Pilih tanggal transaksi"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                className="min-h-[42px] rounded-xl border border-stone-300 bg-white pl-8 pr-3 text-sm text-ink focus:border-brand-600 focus:outline-none"
              />
            </div>
          )}
        </div>
      </div>

      <FilterChips
        ariaLabel="Filter status transaksi"
        value={statusFilter}
        onChange={setStatusFilter}
        options={[
          { value: 'all', label: 'Semua', count: searchFiltered.length },
          { value: 'completed', label: 'Selesai', count: completedCount },
          { value: 'void', label: 'Void', count: voidCount },
        ]}
      />

      {query.isLoading ? (
        <ListSkeleton rows={5} />
      ) : query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : displayedTransactions.length === 0 ? (
        <EmptyState
          icon={<Receipt className="h-6 w-6" />}
          title="Tidak ada transaksi ditemukan"
          description={
            search || statusFilter !== 'all' || dateMode !== 'all'
              ? 'Coba ubah kata kunci pencarian atau filter tanggal/status.'
              : 'Belum ada transaksi tercatat di cabang ini.'
          }
        />
      ) : (
        <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
          {displayedTransactions.map((trx) => {
            const st = trxStatus(trx.status);
            const pm = paymentMethodLabel(trx.paymentMethod);
            const isVoid = trx.status === 'void';
            const isOpeningThis = openingReceiptId === trx.id;
            const isVoidingThis =
              (voidMutation.isPending || requestVoidMutation.isPending) && voidingId === trx.id;

            return (
              <div
                key={trx.id}
                className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-brand-900">
                      {trx.trxNumber}
                    </span>
                    <Badge tone={st.tone}>{st.label}</Badge>
                    <Badge tone={pm.tone}>{pm.label}</Badge>
                    <span
                      className={`text-sm font-extrabold tabular-nums ${
                        isVoid ? 'text-muted line-through' : 'text-brand-900'
                      }`}
                    >
                      {formatRupiah(trx.total)}
                    </span>
                  </div>
                  <p className="text-xs text-muted">
                    {formatDateTimeId(trx.createdAt)} · Barber:{' '}
                    <strong className="text-ink">{trx.barberName}</strong> · Plg:{' '}
                    <strong className="text-ink">{trx.customerName}</strong>
                  </p>
                  <p className="truncate text-xs text-ink">
                    {trx.items.map((i) => `${i.itemName} (×${i.qty})`).join(', ')}
                  </p>
                  {trx.voidReason && (
                    <p className="text-xs font-medium text-danger">Alasan Void: {trx.voidReason}</p>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    loading={isOpeningThis}
                    disabled={isOpeningThis || isVoidingThis}
                    leftIcon={<Printer className="h-3.5 w-3.5" />}
                    onClick={() => void openReceipt(trx.id)}
                  >
                    Struk
                  </Button>

                  {canVoid && trx.status === 'completed' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={isVoidingThis}
                      disabled={isVoidingThis}
                      leftIcon={<Ban className="h-3.5 w-3.5 text-danger" />}
                      onClick={() => void handlePromptVoid(trx, true)}
                    >
                      Void
                    </Button>
                  )}

                  {canRequestVoid && trx.status === 'completed' && (
                    <Button
                      size="sm"
                      variant="outline"
                      loading={isVoidingThis}
                      disabled={isVoidingThis}
                      leftIcon={<Ban className="h-3.5 w-3.5 text-danger" />}
                      onClick={() => void handlePromptVoid(trx, false)}
                    >
                      Ajukan Void
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </Card>
      )}

      {selectedReceipt && (
        <ReceiptPrintModal
          receipt={selectedReceipt.receipt}
          branchLogoPath={selectedReceipt.branchLogoPath}
          whatsappReceiptUrl={selectedReceipt.whatsappReceiptUrl}
          whatsappReceiptText={selectedReceipt.whatsappReceiptText}
          onClose={() => setSelectedReceipt(null)}
        />
      )}
    </div>
  );
}
