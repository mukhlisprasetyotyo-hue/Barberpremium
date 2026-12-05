import {
  EXPENSE_CATEGORY_LABELS,
  type ExpenseCategory,
  type PosPaymentMethod,
  formatRupiah,
} from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, ReceiptText, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { FilterChips, PageActions } from '@/components/ui/FilterChips';
import { Input } from '@/components/ui/Input';
import { BottomSheet } from '@/components/ui/Modal';
import { Select, Textarea } from '@/components/ui/Select';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/StateViews';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import {
  formatDateId,
  getLocalDaysAgoIso,
  getLocalMonthStartIso,
  getLocalTodayIso,
} from '@/lib/date';
import { paymentMethodLabel } from '@/lib/labels';
import { type MeResponse, useAuthStore } from '@/stores/authStore';
import { confirmDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';

interface ExpenseRow {
  id: string;
  expenseDate: string;
  branchName: string;
  category: ExpenseCategory;
  title: string;
  amount: number;
  paymentMethod: PosPaymentMethod;
  notes: string | null;
}

type PeriodFilter = 'month' | 'today' | '7d' | 'all';
type CategoryFilter = 'all' | ExpenseCategory;

const EXPENSE_CATEGORIES = Object.keys(EXPENSE_CATEGORY_LABELS) as ExpenseCategory[];

export function ExpensesPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const activeBranchId = useAuthStore((s) => s.session?.activeBranchId) ?? me.branches[0]?.id ?? '';
  const activeBranch = me.branches.find((b) => b.id === activeBranchId);

  const [period, setPeriod] = useState<PeriodFilter>('month');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [category, setCategory] = useState<ExpenseCategory>('bahan_produk');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>('cash');
  const [expenseDate, setExpenseDate] = useState(() => getLocalTodayIso());
  const [notes, setNotes] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const dateRange = useMemo(() => {
    const today = getLocalTodayIso();
    if (period === 'today') return { from: today, to: today };
    if (period === '7d') return { from: getLocalDaysAgoIso(6), to: today };
    if (period === 'month') return { from: getLocalMonthStartIso(), to: today };
    return { from: '', to: '' };
  }, [period]);

  const query = useQuery({
    queryKey: ['expenses', activeBranchId, dateRange.from, dateRange.to],
    queryFn: () => {
      const params = new URLSearchParams();
      if (activeBranchId) params.set('branchId', activeBranchId);
      if (dateRange.from) params.set('from', dateRange.from);
      if (dateRange.to) params.set('to', dateRange.to);
      const qs = params.toString();
      return apiFetch<{ expenses: ExpenseRow[]; totalAmount: number }>(
        `/api/v1/expenses${qs ? `?${qs}` : ''}`,
      );
    },
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/expenses', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId,
          expenseDate,
          category,
          title: title.trim(),
          amount,
          paymentMethod,
          notes: notes.trim() || null,
        }),
      }),
    onSuccess: () => {
      setTitle('');
      setAmount(0);
      setNotes('');
      setExpenseDate(getLocalTodayIso());
      setCreateOpen(false);
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      showToast('Pengeluaran operasional dicatat.', 'success');
    },
    onError: (err) => {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Gagal mencatat pengeluaran.',
        'error',
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/expenses/${id}`, { method: 'DELETE' }),
    onMutate: (id) => setDeletingId(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      showToast('Pengeluaran dihapus.', 'info');
    },
    onError: (err) => {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Gagal menghapus pengeluaran.',
        'error',
      );
    },
    onSettled: () => setDeletingId(null),
  });

  const allExpenses = query.data?.expenses ?? [];
  const filteredExpenses = useMemo(() => {
    if (categoryFilter === 'all') return allExpenses;
    return allExpenses.filter((e) => e.category === categoryFilter);
  }, [allExpenses, categoryFilter]);

  const filteredTotal = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + e.amount, 0),
    [filteredExpenses],
  );

  async function handleDeleteExpense(exp: ExpenseRow) {
    const ok = await confirmDialog({
      title: 'Hapus Catatan Pengeluaran?',
      message:
        exp.paymentMethod === 'cash'
          ? 'Menghapus pengeluaran tunai akan memperbarui saldo ekspektasi kas laci shift aktif.'
          : 'Catatan pengeluaran ini akan dihapus dari laporan operasional.',
      details: [
        { label: 'Judul', value: exp.title },
        { label: 'Kategori', value: EXPENSE_CATEGORY_LABELS[exp.category] },
        { label: 'Nominal', value: formatRupiah(exp.amount) },
      ],
      confirmLabel: 'Ya, Hapus',
      tone: 'danger',
    });
    if (!ok) return;
    deleteMutation.mutate(exp.id);
  }

  const canSubmit = Boolean(activeBranchId) && title.trim().length >= 2 && amount > 0;

  return (
    <div className="space-y-4">
      <PageActions
        actions={
          <Button
            size="md"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setCreateOpen(true)}
          >
            + Catat Pengeluaran
          </Button>
        }
      >
        <FilterChips
          ariaLabel="Periode pengeluaran"
          value={period}
          onChange={setPeriod}
          options={[
            { value: 'month', label: 'Bulan Ini' },
            { value: 'today', label: 'Hari Ini' },
            { value: '7d', label: '7 Hari' },
            { value: 'all', label: 'Semua' },
          ]}
        />
      </PageActions>

      {/* Total Summary Banner */}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-red-200/80 bg-red-50/60 px-4 py-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-red-900/80">
            Total Pengeluaran Terfilter
          </p>
          <p className="text-xs text-red-900/70">{filteredExpenses.length} catatan biaya</p>
        </div>
        <p className="shrink-0 text-lg font-extrabold tabular-nums text-danger sm:text-xl">
          -{formatRupiah(filteredTotal)}
        </p>
      </div>

      {/* Category Filter Chips */}
      <FilterChips
        ariaLabel="Kategori pengeluaran"
        value={categoryFilter}
        onChange={setCategoryFilter}
        options={[
          { value: 'all', label: 'Semua Kategori', count: allExpenses.length },
          ...EXPENSE_CATEGORIES.map((cat) => ({
            value: cat,
            label: EXPENSE_CATEGORY_LABELS[cat],
          })),
        ]}
      />

      {query.isLoading ? (
        <ListSkeleton rows={4} />
      ) : query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : filteredExpenses.length === 0 ? (
        <EmptyState
          icon={<ReceiptText className="h-6 w-6" />}
          title="Belum ada pengeluaran tercatat"
          description="Catat pengeluaran operasional harian (silet, tisu, listrik, kebersihan) agar laba bersih akurat."
          action={
            <Button
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setCreateOpen(true)}
            >
              + Catat Pengeluaran
            </Button>
          }
        />
      ) : (
        <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
          {filteredExpenses.map((exp) => {
            const pm = paymentMethodLabel(exp.paymentMethod);
            const isDeleting = deleteMutation.isPending && deletingId === exp.id;
            return (
              <div key={exp.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-bold text-brand-900">{exp.title}</span>
                    <Badge tone="neutral">{EXPENSE_CATEGORY_LABELS[exp.category]}</Badge>
                    <Badge tone={pm.tone}>{pm.label}</Badge>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted">
                    {formatDateId(exp.expenseDate)} · {exp.branchName}
                    {exp.notes ? ` · ${exp.notes}` : ''}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="text-sm font-bold tabular-nums text-danger">
                    -{formatRupiah(exp.amount)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Hapus pengeluaran ${exp.title}`}
                    disabled={isDeleting}
                    onClick={() => void handleDeleteExpense(exp)}
                    className="flex h-11 w-11 items-center justify-center rounded-xl text-stone-400 transition hover:bg-red-50 hover:text-danger disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </Card>
      )}

      {/* Create Expense BottomSheet */}
      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Catat Pengeluaran"
        description={activeBranch ? activeBranch.name : undefined}
        footer={
          <Button
            fullWidth
            size="lg"
            leftIcon={<Plus className="h-4 w-4" />}
            disabled={!canSubmit}
            loading={createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            Simpan Pengeluaran
          </Button>
        }
      >
        <div className="space-y-3.5">
          <Select
            label="Kategori"
            value={category}
            onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
          >
            {EXPENSE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {EXPENSE_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </Select>

          <Input
            label="Judul Pengeluaran"
            placeholder="Mis. Beli silet, tisu leher & alkohol"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            autoFocus
          />

          <CurrencyInput
            label="Nominal"
            value={amount}
            onChange={setAmount}
            size="lg"
            placeholder="0"
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Metode Bayar"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PosPaymentMethod)}
              hint={
                paymentMethod === 'cash'
                  ? 'Otomatis memotong kas laci shift aktif'
                  : undefined
              }
            >
              <option value="cash">Tunai (Laci Kasir)</option>
              <option value="transfer">Transfer Bank</option>
              <option value="qris">QRIS</option>
            </Select>

            <Input
              type="date"
              label="Tanggal"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
            />
          </div>

          <Textarea
            label="Catatan (opsional)"
            placeholder="Mis. Pembelian di toko perlengkapan barber"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </BottomSheet>
    </div>
  );
}
