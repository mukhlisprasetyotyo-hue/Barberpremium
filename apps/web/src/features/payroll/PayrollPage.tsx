import {
  ADJUSTMENT_TYPE_LABELS,
  type BarberAdjustmentType,
  formatRupiah,
} from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Plus, ReceiptText, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { FilterChips, PageActions, SectionTitle } from '@/components/ui/FilterChips';
import { Input } from '@/components/ui/Input';
import { BottomSheet } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import {
  EmptyState,
  ErrorState,
  ListSkeleton,
  PlanGateCard,
} from '@/components/ui/StateViews';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import {
  formatDateId,
  getLocalDaysAgoIso,
  getLocalMonthStartIso,
  getLocalPrevMonthRange,
  getLocalTodayIso,
} from '@/lib/date';
import type { MeResponse } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';

interface PayrollRow {
  barberId: string;
  barberName: string;
  homeBranchId: string;
  branchName: string;
  baseSalary: number;
  trxCount: number;
  grossRevenue: number;
  commissionTotal: number;
  bonusTotal: number;
  kasbonTotal: number;
  deductionTotal: number;
  netPayout: number;
}

interface SettlementRow {
  id: string;
  barberName: string;
  branchName: string;
  periodFrom: string;
  periodTo: string;
  netPayout: number;
  paidAt: string;
}

type PeriodPreset = 'this_month' | 'prev_month' | '7d' | 'custom';

const PERIOD_PRESETS: Array<{ value: PeriodPreset; label: string }> = [
  { value: 'this_month', label: 'Bulan Ini' },
  { value: 'prev_month', label: 'Bulan Lalu' },
  { value: '7d', label: '7 Hari' },
  { value: 'custom', label: 'Kustom' },
];

export function PayrollPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);

  const canPayroll = me.subscription.features.barber_full_payroll;

  const [preset, setPreset] = useState<PeriodPreset>('this_month');
  const [from, setFrom] = useState(() => getLocalMonthStartIso());
  const [to, setTo] = useState(() => getLocalTodayIso());

  // Adjustment sheet state
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjBarberId, setAdjBarberId] = useState('');
  const [adjType, setAdjType] = useState<BarberAdjustmentType>('kasbon');
  const [adjAmount, setAdjAmount] = useState(0);
  const [adjNote, setAdjNote] = useState('');

  // Settlement sheet state
  const [settlingRow, setSettlingRow] = useState<PayrollRow | null>(null);
  const [includeBaseSalary, setIncludeBaseSalary] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState<'transfer' | 'cash'>('transfer');
  const [recordAsExpense, setRecordAsExpense] = useState(true);
  const [settlementNotes, setSettlementNotes] = useState('');
  const [settlingBarberId, setSettlingBarberId] = useState<string | null>(null);

  function handlePresetChange(next: PeriodPreset) {
    setPreset(next);
    if (next === 'this_month') {
      setFrom(getLocalMonthStartIso());
      setTo(getLocalTodayIso());
    } else if (next === 'prev_month') {
      const prev = getLocalPrevMonthRange();
      setFrom(prev.from);
      setTo(prev.to);
    } else if (next === '7d') {
      setFrom(getLocalDaysAgoIso(6));
      setTo(getLocalTodayIso());
    }
  }

  const summaryQuery = useQuery({
    queryKey: ['payroll', 'summary', from, to],
    queryFn: () =>
      apiFetch<{ summary: PayrollRow[] }>(`/api/v1/payroll/summary?from=${from}&to=${to}`),
    enabled: canPayroll,
  });

  const settlementsQuery = useQuery({
    queryKey: ['payroll', 'settlements'],
    queryFn: () => apiFetch<{ settlements: SettlementRow[] }>('/api/v1/payroll/settlements'),
    enabled: canPayroll,
  });

  const addAdjMutation = useMutation({
    mutationFn: () => {
      const target = summaryQuery.data?.summary.find((b) => b.barberId === adjBarberId);
      return apiFetch('/api/v1/payroll/adjustments', {
        method: 'POST',
        body: JSON.stringify({
          barberId: adjBarberId,
          branchId: target?.homeBranchId ?? me.branches[0]?.id,
          type: adjType,
          amount: adjAmount,
          note: adjNote.trim() || null,
        }),
      });
    },
    onSuccess: () => {
      setAdjAmount(0);
      setAdjNote('');
      setAdjOpen(false);
      queryClient.invalidateQueries({ queryKey: ['payroll'] });
      showToast(`${ADJUSTMENT_TYPE_LABELS[adjType]} barber berhasil dicatat.`, 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal catat adjustment.', 'error');
    },
  });

  const settleMutation = useMutation({
    mutationFn: (payload: {
      row: PayrollRow;
      includeBaseSalary: boolean;
      recordAsExpense: boolean;
      paymentMethod: 'transfer' | 'cash';
      notes: string | null;
    }) => {
      setSettlingBarberId(payload.row.barberId);
      return apiFetch('/api/v1/payroll/settlements', {
        method: 'POST',
        body: JSON.stringify({
          barberId: payload.row.barberId,
          branchId: payload.row.homeBranchId,
          periodFrom: from,
          periodTo: to,
          includeBaseSalary: payload.includeBaseSalary,
          recordAsExpense: payload.recordAsExpense,
          paymentMethod: payload.paymentMethod,
          notes: payload.notes,
        }),
      });
    },
    onSuccess: (_data, variables) => {
      setSettlingRow(null);
      setSettlementNotes('');
      queryClient.invalidateQueries({ queryKey: ['payroll'] });
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      showToast(
        variables.recordAsExpense
          ? 'Slip gaji ditutup & otomatis dicatat ke Pengeluaran Gaji/Komisi.'
          : 'Slip gaji barber berhasil ditutup.',
        'success',
      );
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal menutup slip gaji.', 'error');
    },
    onSettled: () => {
      setSettlingBarberId(null);
    },
  });

  function openSettleSheet(row: PayrollRow) {
    setSettlingRow(row);
    setIncludeBaseSalary(true);
    setPaymentMethod('transfer');
    setRecordAsExpense(true);
    setSettlementNotes('');
  }

  if (!canPayroll) {
    return (
      <PlanGateCard
        title="Payroll & Settlement Barber Lengkap"
        planName="Bisnis"
        description="Hitung komisi barber otomatis, catat kasbon/bonus/tip, dan tutup slip gaji langsung masuk ke laporan pengeluaran."
        benefits={[
          'Kalkulasi otomatis gaji pokok + komisi layanan/produk',
          'Pencatatan kasbon, bonus, tip, dan potongan terstruktur',
          'Tutup slip gaji & sinkronisasi otomatis ke Pengeluaran Operasional',
        ]}
        isOwner={me.user.baseRole === 'owner'}
      />
    );
  }

  const barbers = summaryQuery.data?.summary ?? [];
  const settlements = settlementsQuery.data?.settlements ?? [];

  const computedSettleNetPayout = settlingRow
    ? (includeBaseSalary ? settlingRow.baseSalary : 0) +
      settlingRow.commissionTotal +
      settlingRow.bonusTotal -
      settlingRow.kasbonTotal -
      settlingRow.deductionTotal
    : 0;

  return (
    <div className="space-y-5">
      <PageActions
        actions={
          <Button
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            disabled={barbers.length === 0}
            onClick={() => {
              if (!adjBarberId && barbers[0]) setAdjBarberId(barbers[0].barberId);
              setAdjOpen(true);
            }}
          >
            + Catat Kasbon / Bonus
          </Button>
        }
      >
        <p className="text-xs font-medium text-muted">
          Periode <strong className="text-ink">{formatDateId(from)}</strong> –{' '}
          <strong className="text-ink">{formatDateId(to)}</strong>
        </p>
      </PageActions>

      {/* Period Filters */}
      <div className="space-y-3">
        <FilterChips
          options={PERIOD_PRESETS}
          value={preset}
          onChange={handlePresetChange}
          ariaLabel="Periode perhitungan gaji"
        />

        <Card className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Dari Tanggal"
            type="date"
            value={from}
            max={to}
            onChange={(e) => {
              setFrom(e.target.value);
              setPreset('custom');
            }}
          />
          <Input
            label="Sampai Tanggal"
            type="date"
            value={to}
            min={from}
            onChange={(e) => {
              setTo(e.target.value);
              setPreset('custom');
            }}
          />
        </Card>
      </div>

      {/* Live Payroll Calculation */}
      <div className="space-y-2.5">
        <SectionTitle
          right={
            barbers.length > 0 ? (
              <span className="text-xs font-semibold tabular-nums text-muted">
                {barbers.length} Barber
              </span>
            ) : undefined
          }
        >
          Kalkulasi Gaji & Komisi Aktif
        </SectionTitle>

        {summaryQuery.isLoading ? (
          <ListSkeleton rows={4} />
        ) : summaryQuery.isError ? (
          <ErrorState
            error={summaryQuery.error}
            onRetry={() => void summaryQuery.refetch()}
            retrying={summaryQuery.isFetching}
          />
        ) : barbers.length === 0 ? (
          <EmptyState
            icon={<Wallet className="h-6 w-6" />}
            title="Belum ada barber terdaftar"
            description="Tambahkan data barber di menu Barber & Komisi terlebih dahulu untuk menghitung slip gaji."
          />
        ) : (
          <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
            {barbers.map((row) => {
              const deductionAndKasbon = row.kasbonTotal + row.deductionTotal;
              const isRowSettling =
                settleMutation.isPending && settlingBarberId === row.barberId;
              return (
                <div
                  key={row.barberId}
                  className="flex flex-col justify-between gap-3 p-4 lg:flex-row lg:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-brand-900">{row.barberName}</span>
                      <Badge tone="neutral">{row.branchName}</Badge>
                      <Badge tone="brand">{row.trxCount} Trx</Badge>
                    </div>
                    <p className="text-xs tabular-nums text-muted">
                      Gapok {formatRupiah(row.baseSalary)} + Komisi{' '}
                      {formatRupiah(row.commissionTotal)} + Bonus/Tip{' '}
                      {formatRupiah(row.bonusTotal)}
                      {deductionAndKasbon > 0 && (
                        <span className="text-danger">
                          {' '}
                          − Kasbon/Potongan {formatRupiah(deductionAndKasbon)}
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-t border-stone-100 pt-3 lg:border-0 lg:pt-0">
                    <div className="lg:text-right">
                      <p className="text-[11px] text-muted">Estimasi Diterima</p>
                      <p
                        className={`text-base font-extrabold tabular-nums ${
                          row.netPayout >= 0 ? 'text-brand-900' : 'text-danger'
                        }`}
                      >
                        {formatRupiah(row.netPayout)}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="success"
                      leftIcon={<CheckCircle2 className="h-4 w-4" />}
                      loading={isRowSettling}
                      onClick={() => openSettleSheet(row)}
                    >
                      Bayar & Tutup Slip
                    </Button>
                  </div>
                </div>
              );
            })}
          </Card>
        )}
      </div>

      {/* Settlement History */}
      <div className="space-y-2.5">
        <SectionTitle>Riwayat Slip Gaji Terbayar</SectionTitle>

        {settlementsQuery.isLoading ? (
          <ListSkeleton rows={3} />
        ) : settlementsQuery.isError ? (
          <ErrorState
            compact
            error={settlementsQuery.error}
            onRetry={() => void settlementsQuery.refetch()}
            retrying={settlementsQuery.isFetching}
          />
        ) : settlements.length === 0 ? (
          <EmptyState
            icon={<ReceiptText className="h-6 w-6" />}
            title="Belum ada riwayat slip gaji"
            description="Slip gaji yang telah diselesaikan dan dibayarkan akan tercatat rapi di sini."
          />
        ) : (
          <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
            {settlements.map((st) => (
              <div
                key={st.id}
                className="flex items-center justify-between gap-3 px-4 py-3.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-bold text-brand-900">
                    {st.barberName} • <span className="font-medium text-muted">{st.branchName}</span>
                  </p>
                  <p className="mt-0.5 tabular-nums text-muted">
                    Periode {formatDateId(st.periodFrom)} – {formatDateId(st.periodTo)} • Dibayar{' '}
                    {formatDateId(st.paidAt)}
                  </p>
                </div>
                <strong className="shrink-0 text-sm font-extrabold tabular-nums text-success">
                  {formatRupiah(st.netPayout)}
                </strong>
              </div>
            ))}
          </Card>
        )}
      </div>

      {/* BottomSheet: Record Kasbon / Bonus / Tip / Deduction */}
      <BottomSheet
        open={adjOpen}
        onClose={() => setAdjOpen(false)}
        title="Catat Kasbon / Bonus / Tip"
        description="Catatan ini akan otomatis dihitung pada slip gaji periode berjalan."
        footer={
          <div className="flex gap-2">
            <Button
              variant="ghost"
              fullWidth
              onClick={() => setAdjOpen(false)}
              disabled={addAdjMutation.isPending}
            >
              Batal
            </Button>
            <Button
              fullWidth
              leftIcon={<Plus className="h-4 w-4" />}
              disabled={!adjBarberId || adjAmount <= 0}
              loading={addAdjMutation.isPending}
              onClick={() => addAdjMutation.mutate()}
            >
              Simpan Catatan
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Select
            label="Pilih Barber"
            value={adjBarberId}
            onChange={(e) => setAdjBarberId(e.target.value)}
          >
            <option value="">-- Pilih Barber --</option>
            {barbers.map((b) => (
              <option key={b.barberId} value={b.barberId}>
                {b.barberName} ({b.branchName})
              </option>
            ))}
          </Select>

          <Select
            label="Jenis Catatan"
            value={adjType}
            onChange={(e) => setAdjType(e.target.value as BarberAdjustmentType)}
          >
            {(Object.keys(ADJUSTMENT_TYPE_LABELS) as BarberAdjustmentType[]).map((t) => (
              <option key={t} value={t}>
                {ADJUSTMENT_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>

          <CurrencyInput
            label="Nominal"
            value={adjAmount}
            onChange={setAdjAmount}
            placeholder="50.000"
          />

          <Input
            label="Catatan (Opsional)"
            placeholder="Mis. Kasbon makan siang / Bonus target mingguan"
            value={adjNote}
            onChange={(e) => setAdjNote(e.target.value)}
          />
        </div>
      </BottomSheet>

      {/* BottomSheet: Payroll Settlement Confirmation */}
      <BottomSheet
        open={Boolean(settlingRow)}
        onClose={() => {
          if (!settleMutation.isPending) setSettlingRow(null);
        }}
        title={settlingRow ? `Tutup Slip Gaji — ${settlingRow.barberName}` : 'Tutup Slip Gaji'}
        description={`Periode ${formatDateId(from)} s/d ${formatDateId(to)}`}
        footer={
          settlingRow ? (
            <div className="flex gap-2">
              <Button
                variant="ghost"
                fullWidth
                onClick={() => setSettlingRow(null)}
                disabled={settleMutation.isPending}
              >
                Batal
              </Button>
              <Button
                variant="success"
                fullWidth
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
                loading={settleMutation.isPending}
                onClick={() =>
                  settleMutation.mutate({
                    row: settlingRow,
                    includeBaseSalary,
                    recordAsExpense,
                    paymentMethod,
                    notes: settlementNotes.trim() || null,
                  })
                }
              >
                Bayar & Tutup Slip
              </Button>
            </div>
          ) : undefined
        }
      >
        {settlingRow && (
          <div className="space-y-4">
            {/* Line-item breakdown */}
            <div className="space-y-2 rounded-2xl border border-stone-200 bg-stone-50 p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted">Gaji Pokok</span>
                <span className="font-semibold tabular-nums text-ink">
                  {includeBaseSalary ? formatRupiah(settlingRow.baseSalary) : 'Rp 0 (dilewati)'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">Komisi ({settlingRow.trxCount} transaksi)</span>
                <span className="font-semibold tabular-nums text-ink">
                  + {formatRupiah(settlingRow.commissionTotal)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">Bonus & Tip</span>
                <span className="font-semibold tabular-nums text-success">
                  + {formatRupiah(settlingRow.bonusTotal)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">Potongan Kasbon & Denda</span>
                <span className="font-semibold tabular-nums text-danger">
                  − {formatRupiah(settlingRow.kasbonTotal + settlingRow.deductionTotal)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-stone-200 pt-2.5 text-sm">
                <span className="font-bold text-brand-900">Total Diterima</span>
                <span
                  className={`text-base font-extrabold tabular-nums ${
                    computedSettleNetPayout >= 0 ? 'text-brand-900' : 'text-danger'
                  }`}
                >
                  {formatRupiah(computedSettleNetPayout)}
                </span>
              </div>
            </div>

            <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-medium text-ink">
              <input
                type="checkbox"
                checked={includeBaseSalary}
                onChange={(e) => setIncludeBaseSalary(e.target.checked)}
                className="h-4 w-4 rounded border-stone-300 text-brand-600 focus:ring-brand-600"
              />
              <span>
                Sertakan Gaji Pokok ({formatRupiah(settlingRow.baseSalary)}) pada slip ini
              </span>
            </label>

            <Select
              label="Metode Pembayaran"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as 'transfer' | 'cash')}
            >
              <option value="transfer">Transfer Bank</option>
              <option value="cash">Tunai (Kas)</option>
            </Select>

            <Select
              label="Catat sebagai Pengeluaran"
              value={recordAsExpense ? 'yes' : 'no'}
              onChange={(e) => setRecordAsExpense(e.target.value === 'yes')}
              hint="Jika aktif, nominal bersih otomatis tercatat pada menu Pengeluaran (kategori Gaji & Komisi)."
            >
              <option value="yes">Ya, catat ke Pengeluaran Operasional</option>
              <option value="no">Tidak, tutup slip gaji saja</option>
            </Select>

            <Input
              label="Catatan Slip (Opsional)"
              placeholder="Mis. Transfer BCA 05 Des"
              value={settlementNotes}
              onChange={(e) => setSettlementNotes(e.target.value)}
            />
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
