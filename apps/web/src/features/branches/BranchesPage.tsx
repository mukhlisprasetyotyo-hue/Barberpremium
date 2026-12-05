import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  ChevronDown,
  ChevronUp,
  Crown,
  ExternalLink,
  ImagePlus,
  Monitor,
  Plus,
  QrCode,
  Save,
  Trash2,
  Upload,
  ZoomIn,
} from 'lucide-react';
import { type ChangeEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CopyButton } from '@/components/ui/CopyButton';
import { PageActions, SectionTitle } from '@/components/ui/FilterChips';
import { Input } from '@/components/ui/Input';
import { BottomSheet, Modal } from '@/components/ui/Modal';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/StateViews';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { compressImageToDataUrl, readAsDataUrl } from '@/lib/image';
import { type MeResponse, useAuthStore } from '@/stores/authStore';
import { confirmDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';

interface BranchRow {
  id: string;
  code: string;
  name: string;
  slug: string;
  address: string | null;
  phone: string | null;
  receiptLogoPath: string | null;
  receiptHeader: string | null;
  receiptFooter: string | null;
  qrisImagePath: string | null;
  showQrisOnPos: boolean;
  isArchivedByPlan: boolean;
  isActive: boolean;
}

interface BranchesResponse {
  branches: BranchRow[];
  quota: { activeCount: number; maxBranches: number; addonBranchesCount: number };
}

const MAX_UPLOAD_FILE_BYTES = 5 * 1024 * 1024; // 5 MB raw file limit

async function processBranchImage(
  file: File,
  kind: 'logo' | 'qris',
): Promise<string> {
  if (file.size > MAX_UPLOAD_FILE_BYTES) {
    throw new Error('Ukuran file gambar terlalu besar (maksimal 5 MB).');
  }
  const directByteLimit = kind === 'logo' ? 260 * 1024 : 400 * 1024;
  const schemaMaxChars = kind === 'logo' ? 395_000 : 590_000;

  let dataUrl: string;
  if (file.size <= directByteLimit) {
    dataUrl = await readAsDataUrl(file);
  } else {
    dataUrl = await compressImageToDataUrl(file, {
      maxSize: kind === 'qris' ? 900 : 520,
      quality: kind === 'qris' ? 0.85 : 0.8,
    });
  }

  if (dataUrl.length > schemaMaxChars) {
    dataUrl = await compressImageToDataUrl(file, {
      maxSize: kind === 'qris' ? 680 : 400,
      quality: 0.72,
    });
  }

  if (dataUrl.length > schemaMaxChars) {
    throw new Error('Resolusi gambar terlalu padat. Gunakan gambar di bawah 500 KB.');
  }
  return dataUrl;
}

function BranchEditorCard({
  branch,
  canWrite,
  expanded,
  onToggleExpand,
  onPreviewImage,
}: {
  branch: BranchRow;
  canWrite: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onPreviewImage: (title: string, src: string) => void;
}) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);

  const isEditable = canWrite && !branch.isArchivedByPlan;

  const [name, setName] = useState(branch.name);
  const [address, setAddress] = useState(branch.address ?? '');
  const [phone, setPhone] = useState(branch.phone ?? '');
  const [receiptHeader, setReceiptHeader] = useState(branch.receiptHeader ?? '');
  const [receiptFooter, setReceiptFooter] = useState(branch.receiptFooter ?? '');
  const [receiptLogoPath, setReceiptLogoPath] = useState<string | null>(branch.receiptLogoPath);
  const [qrisImagePath, setQrisImagePath] = useState<string | null>(branch.qrisImagePath);
  const [showQrisOnPos, setShowQrisOnPos] = useState(branch.showQrisOnPos);

  useEffect(() => {
    setName(branch.name);
    setAddress(branch.address ?? '');
    setPhone(branch.phone ?? '');
    setReceiptHeader(branch.receiptHeader ?? '');
    setReceiptFooter(branch.receiptFooter ?? '');
    setReceiptLogoPath(branch.receiptLogoPath);
    setQrisImagePath(branch.qrisImagePath);
    setShowQrisOnPos(branch.showQrisOnPos);
  }, [
    branch.id,
    branch.name,
    branch.address,
    branch.phone,
    branch.receiptHeader,
    branch.receiptFooter,
    branch.receiptLogoPath,
    branch.qrisImagePath,
    branch.showQrisOnPos,
  ]);

  const isDirty =
    name !== branch.name ||
    address !== (branch.address ?? '') ||
    phone !== (branch.phone ?? '') ||
    receiptHeader !== (branch.receiptHeader ?? '') ||
    receiptFooter !== (branch.receiptFooter ?? '') ||
    receiptLogoPath !== branch.receiptLogoPath ||
    qrisImagePath !== branch.qrisImagePath ||
    showQrisOnPos !== branch.showQrisOnPos;

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/branches/${branch.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim(),
          address: address.trim() || null,
          phone: phone.trim() || null,
          receiptHeader: receiptHeader.trim() || null,
          receiptFooter: receiptFooter.trim() || null,
          receiptLogoPath,
          qrisImagePath,
          showQrisOnPos,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
      showToast(`Pengaturan cabang ${name.trim()} berhasil disimpan.`, 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal menyimpan cabang.', 'error');
    },
  });

  const bmsMutation = useMutation({
    mutationFn: (payload: unknown) =>
      apiFetch<{
        summary: {
          importedServices: number;
          importedBarbers: number;
          importedCustomers: number;
          skippedDuplicates: number;
        };
      }>(`/api/v1/branches/${branch.id}/import-bms`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['services'] });
      queryClient.invalidateQueries({ queryKey: ['barbers'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      const s = res.summary;
      showToast(
        `Impor .bms selesai: ${s.importedServices} layanan, ${s.importedBarbers} barber, ${s.importedCustomers} pelanggan (${s.skippedDuplicates} duplikat dilewati).`,
        'success',
      );
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal impor file .bms.', 'error');
    },
  });

  async function handleImageUpload(
    e: ChangeEvent<HTMLInputElement>,
    kind: 'logo' | 'qris',
    setter: (val: string | null) => void,
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isEditable) return;
    try {
      const dataUrl = await processBranchImage(file, kind);
      setter(dataUrl);
      showToast(
        kind === 'qris'
          ? 'Gambar QRIS siap disimpan. Ketuk gambar untuk cek ketajaman.'
          : 'Logo struk siap disimpan.',
        'info',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload gambar gagal.', 'error');
    }
  }

  async function handleBmsUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isEditable) return;

    let parsedJson: unknown;
    try {
      const text = await file.text();
      parsedJson = JSON.parse(text);
    } catch {
      showToast('File .bms tidak valid atau rusak (bukan format JSON).', 'error');
      return;
    }

    const ok = await confirmDialog({
      title: 'Impor Data Backup (.bms)?',
      message:
        'Layanan, barber, dan pelanggan dari aplikasi Barber Suite offline akan digabungkan ke cabang ini (duplikat dilewati otomatis).',
      details: [
        { label: 'File', value: file.name },
        { label: 'Cabang Tujuan', value: branch.name },
      ],
      confirmLabel: 'Mulai Impor',
    });

    if (ok) {
      bmsMutation.mutate(parsedJson);
    }
  }

  const bookingUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/book/${branch.slug}`
      : `/book/${branch.slug}`;

  return (
    <Card padded={false} className="overflow-hidden">
      {/* Accordion Summary Header */}
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700">
            <Building2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="truncate text-base font-bold text-brand-900">{branch.name}</h2>
              <Badge tone="neutral">{branch.code}</Badge>
              {branch.isArchivedByPlan ? (
                <Badge tone="warning">Read-Only (Downgrade)</Badge>
              ) : (
                <Badge tone="success">Aktif</Badge>
              )}
              {isDirty && isEditable && <Badge tone="brand">Belum Disimpan</Badge>}
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <a
                href={`/book/${branch.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline"
              >
                <span>/book/{branch.slug}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={`/tv/${branch.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-muted hover:text-ink hover:underline"
              >
                <Monitor className="h-3 w-3" />
                <span>Layar TV</span>
              </a>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <CopyButton
            text={bookingUrl}
            label="Link Booking"
            successMessage="Link booking cabang disalin."
          />
          <Button
            size="sm"
            variant={expanded ? 'secondary' : 'outline'}
            rightIcon={
              expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />
            }
            onClick={onToggleExpand}
          >
            {expanded ? 'Tutup' : 'Kelola'}
          </Button>
        </div>
      </div>

      {/* Collapsible Detail & Branding Editor */}
      {expanded && (
        <div className="space-y-4 border-t border-stone-100 bg-canvas/30 p-4">
          {branch.isArchivedByPlan && (
            <div className="flex flex-col justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 sm:flex-row sm:items-center">
              <span>
                Cabang ini berstatus <strong>Read-Only</strong> karena melebihi batas kuota paket
                aktif Anda. Data historis tetap aman.
              </span>
              {canWrite && (
                <Link
                  to="/billing"
                  className="inline-flex min-h-[38px] shrink-0 items-center justify-center rounded-lg bg-brand-900 px-3 font-semibold text-amber-300 hover:bg-stone-800"
                >
                  Aktifkan di Langganan →
                </Link>
              )}
            </div>
          )}

          {/* Top Action Bar inside Expanded Panel */}
          {isEditable && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2.5">
              <div className="text-xs text-muted">
                {isDirty ? (
                  <span className="font-semibold text-brand-700">
                    Ada perubahan pengaturan yang belum disimpan.
                  </span>
                ) : (
                  <span>Impor backup aplikasi offline (.bms) atau perbarui identitas cabang.</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 text-xs font-semibold text-ink transition hover:bg-stone-50 ${
                    bmsMutation.isPending ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                  }`}
                >
                  <Upload className="h-4 w-4 text-brand-600" />
                  <span>{bmsMutation.isPending ? 'Mengimpor…' : 'Impor .bms'}</span>
                  <input
                    type="file"
                    accept=".bms,.json"
                    className="hidden"
                    onChange={(e) => void handleBmsUpload(e)}
                    disabled={!isEditable || bmsMutation.isPending}
                  />
                </label>
              </div>
            </div>
          )}

          {/* Basic Branch Fields */}
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="Nama Cabang"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={!isEditable}
            />
            <Input
              label="Telepon / WA Cabang"
              type="tel"
              inputMode="tel"
              placeholder="0812xxxxxxxx"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              disabled={!isEditable}
            />
            <Input
              label="Alamat Cabang"
              placeholder="Jl. Kemang Raya No. 12"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              disabled={!isEditable}
            />
          </div>

          {/* Custom Branding Struk & QRIS */}
          <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-brand-800">
                Custom Branding Struk Thermal & QRIS POS
              </p>
              <Badge tone="brand">Semua Paket</Badge>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Header Struk"
                placeholder="BARBERSHOP ANDA - CABANG PUSAT"
                value={receiptHeader}
                onChange={(e) => setReceiptHeader(e.target.value)}
                disabled={!isEditable}
              />
              <Input
                label="Footer Struk"
                placeholder="Terima kasih telah berkunjung!"
                value={receiptFooter}
                onChange={(e) => setReceiptFooter(e.target.value)}
                disabled={!isEditable}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {/* Receipt Logo */}
              <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
                <div className="flex items-center gap-3">
                  {receiptLogoPath ? (
                    <button
                      type="button"
                      aria-label={`Perbesar Logo Struk ${branch.name}`}
                      onClick={() => onPreviewImage(`Logo Struk — ${branch.name}`, receiptLogoPath)}
                      className="group relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-stone-200 bg-white p-1"
                    >
                      <img
                        src={receiptLogoPath}
                        alt="Logo Struk"
                        className="h-full w-full object-contain"
                      />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition group-hover:opacity-100">
                        <ZoomIn className="h-4 w-4 text-white" />
                      </span>
                    </button>
                  ) : (
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-dashed border-stone-300 bg-white text-stone-400">
                      <ImagePlus className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-ink">Logo Struk Toko</p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      PNG/JPG maks. 5 MB (otomatis dioptimasi).
                      {receiptLogoPath ? ' Ketuk gambar untuk pratinjau.' : ''}
                    </p>
                  </div>
                </div>

                {isEditable && (
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 text-xs font-semibold text-brand-700 transition hover:bg-stone-50">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{receiptLogoPath ? 'Ganti Logo' : 'Upload Logo'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        disabled={!isEditable}
                        onChange={(e) => void handleImageUpload(e, 'logo', setReceiptLogoPath)}
                      />
                    </label>
                    {receiptLogoPath && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!isEditable}
                        leftIcon={<Trash2 className="h-3.5 w-3.5 text-danger" />}
                        onClick={() => setReceiptLogoPath(null)}
                      >
                        Hapus
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {/* Static QRIS */}
              <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
                <div className="flex items-center gap-3">
                  {qrisImagePath ? (
                    <button
                      type="button"
                      aria-label={`Perbesar QRIS ${branch.name}`}
                      onClick={() => onPreviewImage(`QRIS Statis — ${branch.name}`, qrisImagePath)}
                      className="group relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-stone-200 bg-white p-1"
                    >
                      <img
                        src={qrisImagePath}
                        alt="QRIS Cabang"
                        className="h-full w-full object-contain"
                      />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition group-hover:opacity-100">
                        <ZoomIn className="h-4 w-4 text-white" />
                      </span>
                    </button>
                  ) : (
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-dashed border-stone-300 bg-white text-stone-400">
                      <QrCode className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-ink">QRIS Statis Cabang</p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      Tampil di layar kasir saat pelanggan membayar via QRIS.
                      {qrisImagePath ? ' Ketuk QR untuk cek ketajaman.' : ''}
                    </p>
                  </div>
                </div>

                {isEditable && (
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 text-xs font-semibold text-brand-700 transition hover:bg-stone-50">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{qrisImagePath ? 'Ganti QRIS' : 'Upload QRIS'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        disabled={!isEditable}
                        onChange={(e) => void handleImageUpload(e, 'qris', setQrisImagePath)}
                      />
                    </label>
                    {qrisImagePath && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!isEditable}
                        leftIcon={<Trash2 className="h-3.5 w-3.5 text-danger" />}
                        onClick={() => setQrisImagePath(null)}
                      >
                        Hapus
                      </Button>
                    )}
                  </div>
                )}

                <label
                  className={`flex min-h-[44px] items-center gap-2.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-ink ${
                    isEditable ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={showQrisOnPos}
                    onChange={(e) => setShowQrisOnPos(e.target.checked)}
                    disabled={!isEditable}
                    className="h-4 w-4 rounded border-stone-300 text-brand-600 focus:ring-brand-600"
                  />
                  <span>Tampilkan otomatis gambar QRIS di POS saat metode QRIS dipilih</span>
                </label>
              </div>
            </div>
          </div>

          {/* Bottom Save Action */}
          {isEditable && (
            <div className="flex flex-col items-stretch justify-between gap-2 pt-1 sm:flex-row sm:items-center">
              <p className="text-xs text-muted">
                {isDirty
                  ? 'Klik tombol simpan untuk menerapkan perubahan cabang ini.'
                  : 'Seluruh pengaturan cabang sudah tersimpan.'}
              </p>
              <Button
                leftIcon={<Save className="h-4 w-4" />}
                disabled={!isEditable || !isDirty || name.trim().length < 2}
                loading={saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
              >
                Simpan Perubahan Cabang
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

export function BranchesPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const activeBranchId = useAuthStore((s) => s.session?.activeBranchId) ?? me.branches[0]?.id ?? '';

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() =>
    activeBranchId ? { [activeBranchId]: true } : {},
  );
  const [previewModal, setPreviewModal] = useState<{ title: string; src: string } | null>(null);

  // Create Branch Sheet state
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newPhone, setNewPhone] = useState('');

  const query = useQuery({
    queryKey: ['branches'],
    queryFn: () => apiFetch<BranchesResponse>('/api/v1/branches'),
  });

  // Ensure at least one branch starts expanded once loaded if activeBranchId wasn't matched
  useEffect(() => {
    const list = query.data?.branches;
    if (!list || list.length === 0) return;
    setExpandedIds((prev) => {
      if (Object.keys(prev).length > 0) return prev;
      const defaultId = list.find((b) => b.id === activeBranchId)?.id ?? list[0]!.id;
      return { [defaultId]: true };
    });
  }, [query.data?.branches, activeBranchId]);

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ branch: BranchRow }>('/api/v1/branches', {
        method: 'POST',
        body: JSON.stringify({
          name: newName.trim(),
          address: newAddress.trim() || undefined,
          phone: newPhone.trim() || undefined,
        }),
      }),
    onSuccess: (res) => {
      setNewName('');
      setNewAddress('');
      setNewPhone('');
      setCreateOpen(false);
      setExpandedIds((prev) => ({ ...prev, [res.branch.id]: true }));
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
      showToast('Cabang baru berhasil ditambahkan!', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal menambah cabang.', 'error');
    },
  });

  const canWrite = me.user.baseRole === 'owner';
  const quota = query.data?.quota;
  const isAtQuota =
    quota !== undefined && quota.maxBranches !== -1 && quota.activeCount >= quota.maxBranches;

  const branches = query.data?.branches ?? [];

  return (
    <div className="space-y-5">
      <PageActions
        actions={
          <div className="flex items-center gap-2">
            {quota && (
              <Badge tone={isAtQuota ? 'warning' : 'brand'} className="tabular-nums">
                Cabang: {quota.activeCount} /{' '}
                {quota.maxBranches === -1 ? 'Unlimited' : quota.maxBranches}
              </Badge>
            )}
            {canWrite && (
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                disabled={isAtQuota}
                onClick={() => setCreateOpen(true)}
              >
                + Tambah Cabang
              </Button>
            )}
          </div>
        }
      >
        <p className="text-xs font-medium text-muted">
          Kelola identitas cabang, link booking online, branding struk thermal, QRIS statis, dan
          impor data <code className="rounded bg-stone-200/70 px-1 py-0.5">.bms</code>.
        </p>
      </PageActions>

      {/* Quota Limit Upgrade Banner */}
      {canWrite && isAtQuota && quota && (
        <Card className="flex flex-col justify-between gap-3 border-amber-200 bg-amber-50/70 sm:flex-row sm:items-center">
          <div className="space-y-0.5">
            <p className="text-sm font-bold text-amber-950">
              Kuota cabang aktif penuh ({quota.activeCount}/{quota.maxBranches})
            </p>
            <p className="text-xs text-amber-900/80">
              Upgrade paket langganan atau tambahkan add-on cabang untuk membuka cabang baru.
            </p>
          </div>
          <Link
            to="/billing"
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-900 px-4 text-xs font-semibold text-amber-300 transition hover:bg-stone-800"
          >
            <Crown className="h-4 w-4" />
            Upgrade / Add-on Cabang
          </Link>
        </Card>
      )}

      <div className="space-y-3">
        <SectionTitle>Daftar Cabang ({branches.length})</SectionTitle>

        {query.isLoading ? (
          <ListSkeleton rows={3} />
        ) : query.isError ? (
          <ErrorState
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : branches.length === 0 ? (
          <EmptyState
            icon={<Building2 className="h-6 w-6" />}
            title="Belum ada cabang"
            description="Tambahkan cabang barbershop Anda untuk mengatur struk dan layanan."
          />
        ) : (
          <div className="space-y-3">
            {branches.map((branch) => (
              <BranchEditorCard
                key={branch.id}
                branch={branch}
                canWrite={canWrite}
                expanded={Boolean(expandedIds[branch.id])}
                onToggleExpand={() =>
                  setExpandedIds((prev) => ({ ...prev, [branch.id]: !prev[branch.id] }))
                }
                onPreviewImage={(title, src) => setPreviewModal({ title, src })}
              />
            ))}
          </div>
        )}
      </div>

      {/* BottomSheet: Create New Branch */}
      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tambah Cabang Baru"
        description="Link booking online & layar antrean TV untuk cabang baru akan dibuat otomatis."
        footer={
          <div className="flex gap-2">
            <Button
              variant="ghost"
              fullWidth
              onClick={() => setCreateOpen(false)}
              disabled={createMutation.isPending}
            >
              Batal
            </Button>
            <Button
              fullWidth
              leftIcon={<Plus className="h-4 w-4" />}
              disabled={isAtQuota || newName.trim().length < 2}
              loading={createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              Simpan Cabang Baru
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label="Nama Cabang"
            placeholder="Mis. Cabang Kemang"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <Input
            label="Telepon / WhatsApp Cabang (Opsional)"
            type="tel"
            inputMode="tel"
            placeholder="0812xxxxxxxx"
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
          />
          <Input
            label="Alamat Singkat (Opsional)"
            placeholder="Jl. Kemang Selatan No. 8"
            value={newAddress}
            onChange={(e) => setNewAddress(e.target.value)}
          />
        </div>
      </BottomSheet>

      {/* Modal: Full-Resolution Preview for Logo / QRIS */}
      <Modal
        open={Boolean(previewModal)}
        onClose={() => setPreviewModal(null)}
        title={previewModal?.title ?? 'Pratinjau Gambar'}
        description="Pastikan kode QR atau logo terlihat tajam dan tidak terpotong."
        footer={
          <Button variant="secondary" fullWidth onClick={() => setPreviewModal(null)}>
            Tutup Pratinjau
          </Button>
        }
      >
        {previewModal && (
          <div className="flex items-center justify-center rounded-2xl border border-stone-200 bg-stone-50 p-4">
            <img
              src={previewModal.src}
              alt={previewModal.title}
              className="max-h-[60vh] w-auto rounded-lg object-contain"
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
