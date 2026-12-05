import { formatPhoneDisplay, formatRupiah } from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ExternalLink,
  Loader2,
  MessageCircle,
  Pencil,
  Plus,
  Upload,
  Users,
} from 'lucide-react';
import { type ChangeEvent, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FilterChips, PageActions } from '@/components/ui/FilterChips';
import { Input } from '@/components/ui/Input';
import { BottomSheet } from '@/components/ui/Modal';
import { SearchInput } from '@/components/ui/SearchInput';
import { Textarea } from '@/components/ui/Select';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/StateViews';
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
  stampBalance: number;
  visitCount: number;
  totalSpent: number;
  lastVisitAt: string | null;
  followupWhatsappUrl: string | null;
}

type CustomerFilter = 'all' | 'inactive30';

export function CustomersPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const activeBranchId = useAuthStore((s) => s.session?.activeBranchId) ?? me.branches[0]?.id ?? '';
  const canImportCsv =
    me.user.baseRole === 'owner' || me.user.baseRole === 'branch_manager';

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [filterMode, setFilterMode] = useState<CustomerFilter>('all');

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerRow | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');

  const onlyInactive30 = filterMode === 'inactive30';

  const query = useQuery({
    queryKey: ['customers', debouncedSearch, onlyInactive30, activeBranchId],
    queryFn: () => {
      const params = new URLSearchParams();
      if (debouncedSearch.trim()) params.set('q', debouncedSearch.trim());
      if (onlyInactive30) params.set('inactiveDays', '30');
      if (activeBranchId) params.set('branchId', activeBranchId);
      return apiFetch<{ customers: CustomerRow[]; sharedAcrossBranches: boolean }>(
        `/api/v1/customers?${params.toString()}`,
      );
    },
  });

  function openCreateSheet() {
    setEditingCustomer(null);
    setName('');
    setPhone('');
    setNotes('');
    setSheetOpen(true);
  }

  function openEditSheet(c: CustomerRow) {
    setEditingCustomer(c);
    setName(c.name);
    setPhone(c.phone ?? '');
    setNotes(c.notes ?? '');
    setSheetOpen(true);
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      if (editingCustomer) {
        return apiFetch(`/api/v1/customers/${editingCustomer.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            phone: phone.trim() || null,
            notes: notes.trim() || null,
          }),
        });
      }
      return apiFetch('/api/v1/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim() || null,
          notes: notes.trim() || null,
          originBranchId: activeBranchId || null,
        }),
      });
    },
    onSuccess: () => {
      const wasEdit = Boolean(editingCustomer);
      setSheetOpen(false);
      setEditingCustomer(null);
      setName('');
      setPhone('');
      setNotes('');
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      showToast(
        wasEdit ? 'Data pelanggan berhasil diperbarui.' : 'Pelanggan baru ditambahkan.',
        'success',
      );
    },
    onError: (err) => {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Gagal menyimpan pelanggan.',
        'error',
      );
    },
  });

  const bulkImportMutation = useMutation({
    mutationFn: (rows: Array<{ name: string; phone?: string; notes?: string }>) =>
      apiFetch<{ imported: number; skippedDuplicates: number }>('/api/v1/customers/import', {
        method: 'POST',
        body: JSON.stringify({ branchId: activeBranchId || undefined, customers: rows }),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      showToast(
        `Import CSV selesai: ${res.imported} pelanggan masuk, ${res.skippedDuplicates} duplikat dilewati.`,
        'success',
      );
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Import CSV gagal.', 'error');
    },
  });

  async function handleCsvUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const parsed: Array<{ name: string; phone?: string; notes?: string }> = [];
      for (let i = 0; i < lines.length; i++) {
        const cols = lines[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
        if (i === 0 && cols[0]?.toLowerCase().includes('nama')) continue;
        if (cols[0]) {
          parsed.push({
            name: cols[0],
            phone: cols[1] || undefined,
            notes: cols[2] || undefined,
          });
        }
      }
      if (parsed.length === 0) {
        showToast('Tidak ada baris valid (format CSV: nama,telepon,catatan).', 'error');
        return;
      }
      bulkImportMutation.mutate(parsed);
    } finally {
      e.target.value = '';
    }
  }

  const customers = query.data?.customers ?? [];

  return (
    <div className="space-y-4">
      <PageActions
        actions={
          <>
            {canImportCsv && (
              <label
                title="Format kolom CSV: nama,telepon,catatan"
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 text-xs font-semibold text-ink transition hover:bg-stone-50 ${
                  bulkImportMutation.isPending ? 'cursor-wait opacity-60' : 'cursor-pointer'
                }`}
              >
                {bulkImportMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
                ) : (
                  <Upload className="h-4 w-4 text-brand-600" />
                )}
                <span>{bulkImportMutation.isPending ? 'Mengimpor…' : 'Import CSV'}</span>
                <input
                  type="file"
                  accept=".csv"
                  disabled={bulkImportMutation.isPending}
                  className="hidden"
                  onChange={(e) => void handleCsvUpload(e)}
                />
              </label>
            )}
            <Button
              size="md"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={openCreateSheet}
            >
              + Pelanggan
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {query.data?.sharedAcrossBranches && <Badge tone="brand">Shared Lintas Cabang</Badge>}
          {canImportCsv && (
            <span className="text-xs text-muted">CSV: nama,telepon,catatan</span>
          )}
        </div>
      </PageActions>

      <SearchInput
        value={search}
        onChange={setSearch}
        placeholder="Cari nama atau nomor WhatsApp pelanggan…"
      />

      <FilterChips
        ariaLabel="Filter pelanggan"
        value={filterMode}
        onChange={setFilterMode}
        options={[
          { value: 'all', label: 'Semua Pelanggan' },
          { value: 'inactive30', label: 'Perlu Follow-Up (>30 Hari)' },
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
      ) : customers.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title={
            onlyInactive30
              ? 'Tidak ada pelanggan pasif >30 hari'
              : search.trim()
                ? 'Pelanggan tidak ditemukan'
                : 'Belum ada data pelanggan'
          }
          description={
            onlyInactive30
              ? 'Semua pelanggan Anda masih aktif berkunjung dalam 30 hari terakhir.'
              : 'Tambahkan pelanggan tetap untuk mencatat riwayat kunjungan, stempel loyalitas, dan preferensi cukur.'
          }
          action={
            !onlyInactive30 ? (
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={openCreateSheet}
              >
                + Tambah Pelanggan
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
          {customers.map((c) => (
            <div
              key={c.id}
              className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm font-bold text-brand-900">{c.name}</span>
                  <Badge tone="neutral">{formatPhoneDisplay(c.phone)}</Badge>
                  <Badge tone="brand">Stempel: {c.stampBalance}</Badge>
                </div>
                <p className="text-xs tabular-nums text-muted">
                  {c.visitCount} kunjungan · Total belanja {formatRupiah(c.totalSpent)}
                  {c.lastVisitAt ? ` · Terakhir: ${formatDateId(c.lastVisitAt)}` : ''}
                </p>
                {c.notes && <p className="text-xs italic text-ink">“{c.notes}”</p>}
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {c.followupWhatsappUrl && (
                  <a
                    href={c.followupWhatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-success px-3.5 text-xs font-semibold text-white transition hover:bg-green-700 active:scale-[0.98]"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Follow-Up WA
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Pencil className="h-3.5 w-3.5" />}
                  onClick={() => openEditSheet(c)}
                >
                  Edit
                </Button>
              </div>
            </div>
          ))}
        </Card>
      )}

      {/* Add / Edit Customer BottomSheet */}
      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={editingCustomer ? 'Edit Pelanggan' : 'Tambah Pelanggan'}
        description="Simpan nomor WhatsApp untuk struk digital & follow-up manual."
        footer={
          <Button
            fullWidth
            size="lg"
            disabled={name.trim().length < 2}
            loading={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
          >
            {editingCustomer ? 'Simpan Perubahan' : 'Simpan Pelanggan'}
          </Button>
        }
      >
        <div className="space-y-3.5">
          <Input
            label="Nama Pelanggan"
            placeholder="Contoh: Andi Pratama"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
          <Input
            label="Nomor WhatsApp (opsional)"
            type="tel"
            inputMode="tel"
            placeholder="0812xxxx"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <Textarea
            label="Catatan Preferensi Teks (opsional)"
            placeholder="Mis. Fade tipis samping, atas potong 1 jari"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </BottomSheet>
    </div>
  );
}
