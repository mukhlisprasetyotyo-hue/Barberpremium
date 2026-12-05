import { formatRupiah } from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Lock,
  MessageCircle,
  PlayCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { SectionTitle } from '@/components/ui/FilterChips';
import { Input } from '@/components/ui/Input';
import { EmptyState, ErrorState, ListSkeleton, StatSkeleton } from '@/components/ui/StateViews';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { formatDateId, formatDateTimeId } from '@/lib/date';
import { shiftStatus } from '@/lib/labels';
import { type MeResponse, useAuthStore } from '@/stores/authStore';
import { confirmDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';

interface ShiftRow {
  id: string;
  shiftDate: string;
  branchName?: string;
  openedAt: string;
  closedAt: string | null;
  openedByName: string;
  closedByName: string | null;
  openingCash: number;
  expectedCashSales: number;
  expectedCashExpenses: number;
  expectedCashDrawer: number;
  actualCashCounted: number | null;
  cashVariance: number | null;
  totalQris: number;
  totalTransfer: number;
  trxCount: number;
  status: 'open' | 'closed';
}

const OPEN_CASH_PRESETS = [100_000, 200_000, 300_000, 500_000] as const;

export function ShiftsPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const activeBranchId = useAuthStore((s) => s.session?.activeBranchId) ?? me.branches[0]?.id ?? '';

  const [openingCash, setOpeningCash] = useState<number>(200_000);
  const [actualCash, setActualCash] = useState<number | null>(null);
  const [closeNotes, setCloseNotes] = useState('');
  const [lastClosingWaUrl, setLastClosingWaUrl] = useState<string | null>(null);

  useEffect(() => {
    setActualCash(null);
    setCloseNotes('');
  }, [activeBranchId]);

  const currentQuery = useQuery({
    queryKey: ['shifts', 'current', activeBranchId],
    queryFn: () =>
      apiFetch<{ shift: ShiftRow | null }>(`/api/v1/shifts/current?branchId=${activeBranchId}`),
    enabled: Boolean(activeBranchId),
  });

  const historyQuery = useQuery({
    queryKey: ['shifts', 'history', activeBranchId],
    queryFn: () =>
      apiFetch<{ shifts: ShiftRow[] }>(
        `/api/v1/shifts${activeBranchId ? `?branchId=${activeBranchId}` : ''}`,
      ),
  });

  const openMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/shifts/open', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId,
          openingCash,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      showToast('Shift kasir berhasil dibuka!', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal membuka shift.', 'error');
    },
  });

  const closeMutation = useMutation({
    mutationFn: ({ shiftId, counted }: { shiftId: string; counted: number }) =>
      apiFetch<{ shift: ShiftRow; whatsappClosingUrl: string | null }>(
        `/api/v1/shifts/${shiftId}/close`,
        {
          method: 'POST',
          body: JSON.stringify({
            actualCashCounted: counted,
            notes: closeNotes.trim() || null,
          }),
        },
      ),
    onSuccess: (res) => {
      setActualCash(null);
      setCloseNotes('');
      setLastClosingWaUrl(res.whatsappClosingUrl);
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      queryClient.invalidateQueries({ queryKey: ['audit'] });
      showToast('Shift kasir berhasil ditutup!', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal menutup shift.', 'error');
    },
  });

  const activeShift = currentQuery.data?.shift ?? null;
  const liveVariance =
    activeShift && actualCash !== null ? actualCash - activeShift.expectedCashDrawer : null;

  async function handleConfirmClose(shift: ShiftRow) {
    if (actualCash === null) return;
    const variance = actualCash - shift.expectedCashDrawer;
    const varianceText =
      variance === 0
        ? 'Kas Pas (Rp 0)'
        : variance > 0
          ? `Selisih Lebih +${formatRupiah(variance)}`
          : `Selisih Kurang -${formatRupiah(Math.abs(variance))}`;

    const ok = await confirmDialog({
      title: 'Tutup Shift Kasir?',
      message:
        variance !== 0
          ? 'Terdapat selisih antara uang fisik yang dihitung dan catatan sistem. Pastikan uang di laci sudah dihitung ulang.'
          : 'Pastikan seluruh uang tunai di laci sudah dihitung dengan benar.',
      details: [
        { label: 'Seharusnya di Laci', value: formatRupiah(shift.expectedCashDrawer) },
        { label: 'Kas Fisik Dihitung', value: formatRupiah(actualCash) },
        { label: 'Status Selisih', value: varianceText },
        { label: 'Jumlah Transaksi', value: `${shift.trxCount} transaksi` },
      ],
      confirmLabel: 'Ya, Tutup Shift',
      tone: variance < 0 ? 'danger' : variance > 0 ? 'warning' : 'brand',
    });
    if (!ok) return;
    closeMutation.mutate({ shiftId: shift.id, counted: actualCash });
  }

  return (
    <div className="space-y-5">
      {lastClosingWaUrl && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-emerald-200 bg-emerald-50/80">
          <p className="text-xs font-semibold text-emerald-950">
            Shift berhasil ditutup! Kirim laporan rekap tutup shift ke WhatsApp Owner:
          </p>
          <a
            href={lastClosingWaUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-success px-4 text-xs font-semibold text-white transition hover:bg-green-700 active:scale-[0.98]"
          >
            <MessageCircle className="h-4 w-4" />
            Kirim Laporan Closing ke WA Owner
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </Card>
      )}

      {/* Active Shift or Open Shift Form (loading/error checked BEFORE form to prevent flash) */}
      {currentQuery.isLoading ? (
        <StatSkeleton count={4} />
      ) : currentQuery.isError ? (
        <ErrorState
          error={currentQuery.error}
          onRetry={() => void currentQuery.refetch()}
          retrying={currentQuery.isFetching}
        />
      ) : !activeShift ? (
        <Card className="max-w-lg space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-900 text-amber-400">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-brand-900">Buka Shift Kasir Baru</h2>
              <p className="text-xs text-muted">Catat modal uang kembalian awal di laci kas</p>
            </div>
          </div>

          <CurrencyInput
            label="Modal Awal Kas di Laci"
            value={openingCash}
            onChange={setOpeningCash}
            size="lg"
          />

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-muted">Pilih Cepat Nominal</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {OPEN_CASH_PRESETS.map((preset) => {
                const selected = openingCash === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setOpeningCash(preset)}
                    className={`min-h-[42px] rounded-xl border px-2 text-xs font-bold tabular-nums transition active:scale-95 ${
                      selected
                        ? 'border-brand-900 bg-brand-900 text-white shadow-sm'
                        : 'border-stone-200 bg-white text-brand-900 hover:border-brand-400'
                    }`}
                  >
                    {formatRupiah(preset)}
                  </button>
                );
              })}
            </div>
          </div>

          <Button
            fullWidth
            size="lg"
            leftIcon={<PlayCircle className="h-4 w-4" />}
            loading={openMutation.isPending}
            onClick={() => openMutation.mutate()}
          >
            Buka Shift Sekarang
          </Button>
        </Card>
      ) : (
        <Card className="space-y-4 border-brand-300">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-brand-900">Shift Sedang Berjalan</h2>
              <p className="text-xs text-muted">
                Dibuka oleh {activeShift.openedByName} · {formatDateTimeId(activeShift.openedAt)}
              </p>
            </div>
            <Badge tone={shiftStatus(activeShift.status).tone}>
              {shiftStatus(activeShift.status).label} · {activeShift.trxCount} Transaksi
            </Badge>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-stone-200 bg-canvas p-3">
              <p className="text-[11px] text-muted">Modal Awal</p>
              <p className="mt-0.5 text-sm font-bold tabular-nums text-brand-900">
                {formatRupiah(activeShift.openingCash)}
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-canvas p-3">
              <p className="text-[11px] text-muted">Penjualan Tunai</p>
              <p className="mt-0.5 text-sm font-bold tabular-nums text-success">
                +{formatRupiah(activeShift.expectedCashSales)}
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-canvas p-3">
              <p className="text-[11px] text-muted">Pengeluaran Tunai</p>
              <p className="mt-0.5 text-sm font-bold tabular-nums text-danger">
                -{formatRupiah(activeShift.expectedCashExpenses)}
              </p>
            </div>
            <div className="rounded-xl border border-brand-200 bg-brand-50 p-3">
              <p className="text-[11px] font-semibold text-brand-800">Seharusnya di Laci</p>
              <p className="mt-0.5 text-base font-extrabold tabular-nums text-brand-900">
                {formatRupiah(activeShift.expectedCashDrawer)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-xs text-muted">
            <span>
              Total QRIS:{' '}
              <strong className="tabular-nums text-ink">
                {formatRupiah(activeShift.totalQris)}
              </strong>
            </span>
            <span>
              Total Transfer:{' '}
              <strong className="tabular-nums text-ink">
                {formatRupiah(activeShift.totalTransfer)}
              </strong>
            </span>
          </div>

          <div className="space-y-3 border-t border-stone-100 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-brand-900">Hitung Kas Fisik & Tutup Shift</span>
              <button
                type="button"
                onClick={() => setActualCash(activeShift.expectedCashDrawer)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-3 text-xs font-bold text-brand-800 transition hover:bg-brand-100 active:scale-95"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-brand-700" />
                Sesuai Laci ({formatRupiah(activeShift.expectedCashDrawer)})
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <CurrencyInput
                label="Kas Fisik Dihitung"
                value={actualCash ?? 0}
                onChange={(v) => setActualCash(v)}
                size="lg"
                placeholder={activeShift.expectedCashDrawer.toLocaleString('id-ID')}
              />
              <Input
                label="Catatan Closing (opsional)"
                placeholder="Mis. uang kembalian pas"
                value={closeNotes}
                onChange={(e) => setCloseNotes(e.target.value)}
              />
            </div>

            {/* Live Cash Variance Preview Box */}
            {liveVariance !== null && (
              <div
                className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-sm font-bold ${
                  liveVariance === 0
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : liveVariance > 0
                      ? 'border-blue-200 bg-blue-50 text-blue-800'
                      : 'border-red-200 bg-red-50 text-danger'
                }`}
              >
                <span>
                  {liveVariance === 0
                    ? 'Kas Pas ✓'
                    : liveVariance > 0
                      ? 'Selisih Lebih'
                      : 'Selisih Kurang'}
                </span>
                <span className="tabular-nums text-base font-extrabold">
                  {liveVariance === 0
                    ? 'Rp 0 (Sesuai Laci)'
                    : liveVariance > 0
                      ? `+${formatRupiah(liveVariance)}`
                      : `-${formatRupiah(Math.abs(liveVariance))}`}
                </span>
              </div>
            )}

            <Button
              fullWidth
              size="lg"
              variant="secondary"
              leftIcon={<Lock className="h-4 w-4" />}
              disabled={actualCash === null}
              loading={closeMutation.isPending}
              onClick={() => void handleConfirmClose(activeShift)}
            >
              Tutup Shift & Simpan Rekap
            </Button>
          </div>
        </Card>
      )}

      {/* Shift History */}
      <section className="space-y-2.5">
        <SectionTitle>Riwayat Shift Kasir</SectionTitle>

        {historyQuery.isLoading ? (
          <ListSkeleton rows={3} />
        ) : historyQuery.isError ? (
          <ErrorState
            error={historyQuery.error}
            onRetry={() => void historyQuery.refetch()}
            retrying={historyQuery.isFetching}
          />
        ) : (historyQuery.data?.shifts.length ?? 0) === 0 ? (
          <EmptyState
            icon={<Clock className="h-6 w-6" />}
            title="Belum ada riwayat shift"
            description="Riwayat buka dan tutup shift kasir akan muncul secara otomatis di sini."
          />
        ) : (
          <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
            {historyQuery.data!.shifts.map((s) => {
              const st = shiftStatus(s.status);
              return (
                <div
                  key={s.id}
                  className="flex flex-col justify-between gap-2 p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-brand-900">
                        {formatDateId(s.shiftDate)}
                        {s.branchName ? ` · ${s.branchName}` : ''}
                      </span>
                      <Badge tone={st.tone}>{st.label}</Badge>
                      {s.cashVariance !== null &&
                        (s.cashVariance === 0 ? (
                          <Badge tone="success">Kas Pas</Badge>
                        ) : s.cashVariance > 0 ? (
                          <Badge tone="brand">Lebih +{formatRupiah(s.cashVariance)}</Badge>
                        ) : (
                          <Badge tone="danger">
                            Kurang -{formatRupiah(Math.abs(s.cashVariance))}
                          </Badge>
                        ))}
                    </div>
                    <p className="mt-1 text-xs tabular-nums text-muted">
                      {s.trxCount} transaksi · Laci {formatRupiah(s.expectedCashDrawer)}
                      {s.actualCashCounted !== null
                        ? ` · Fisik ${formatRupiah(s.actualCashCounted)}`
                        : ''}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-muted">
                    Kasir: {s.closedByName ?? s.openedByName}
                  </span>
                </div>
              );
            })}
          </Card>
        )}
      </section>
    </div>
  );
}
