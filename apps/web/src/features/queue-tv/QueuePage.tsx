import type { BookingStatus } from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Play,
  Plus,
  Tv,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CopyButton } from '@/components/ui/CopyButton';
import { FilterChips, PageActions } from '@/components/ui/FilterChips';
import { Input } from '@/components/ui/Input';
import { BottomSheet } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { EmptyState, ErrorState, ListSkeleton, PlanGateCard } from '@/components/ui/StateViews';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { queueStatus } from '@/lib/labels';
import { type MeResponse, useAuthStore } from '@/stores/authStore';
import { confirmDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';

interface BookingRow {
  id: string;
  bookingCode: string;
  source: 'online' | 'walk_in';
  customerName: string;
  customerPhone: string | null;
  barberId: string | null;
  barberName: string | null;
  serviceId: string | null;
  serviceName: string | null;
  slotTime: string;
  queueNumber: number;
  status: BookingStatus;
}

interface ServiceOption {
  id: string;
  name: string;
  isActive: boolean;
}

interface BarberOption {
  id: string;
  name: string;
  isActive: boolean;
}

type QueueTab = 'active' | 'history';

const ACTIVE_STATUSES: ReadonlySet<BookingStatus> = new Set([
  'booked',
  'checked_in',
  'in_service',
]);

export function QueuePage({ me }: { me: MeResponse }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const activeBranchId = useAuthStore((s) => s.session?.activeBranchId) ?? me.branches[0]?.id ?? '';
  const activeBranch = me.branches.find((b) => b.id === activeBranchId);
  const canQueue = me.subscription.features.tv_queue_display;

  const [tab, setTab] = useState<QueueTab>('active');
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInServiceId, setWalkInServiceId] = useState('');
  const [walkInBarberId, setWalkInBarberId] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['bookings', activeBranchId],
    queryFn: () =>
      apiFetch<{ bookings: BookingRow[] }>(`/api/v1/bookings?branchId=${activeBranchId}`),
    enabled: canQueue && Boolean(activeBranchId),
    refetchInterval: 10_000,
  });

  const servicesQuery = useQuery({
    queryKey: ['services', activeBranchId],
    queryFn: () =>
      apiFetch<{ services: ServiceOption[] }>(`/api/v1/services?branchId=${activeBranchId}`),
    enabled: canQueue && Boolean(activeBranchId),
  });

  const barbersQuery = useQuery({
    queryKey: ['barbers', activeBranchId],
    queryFn: () =>
      apiFetch<{ barbers: BarberOption[] }>(`/api/v1/barbers?branchId=${activeBranchId}`),
    enabled: canQueue && Boolean(activeBranchId),
  });

  const activeServices = useMemo(
    () => (servicesQuery.data?.services ?? []).filter((s) => s.isActive),
    [servicesQuery.data],
  );
  const activeBarbers = useMemo(
    () => (barbersQuery.data?.barbers ?? []).filter((b) => b.isActive),
    [barbersQuery.data],
  );

  const walkInMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/bookings/walk-in', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId,
          customerName: walkInName.trim(),
          customerPhone: walkInPhone.trim() || null,
          serviceId: walkInServiceId || null,
          barberId: walkInBarberId || null,
        }),
      }),
    onSuccess: () => {
      setWalkInName('');
      setWalkInPhone('');
      setWalkInServiceId('');
      setWalkInBarberId('');
      setWalkInOpen(false);
      setTab('active');
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
      showToast('Pelanggan ditambahkan ke antrean digital.', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal tambah antrean.', 'error');
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: BookingStatus }) =>
      apiFetch(`/api/v1/bookings/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onMutate: (vars) => {
      setUpdatingId(vars.id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
      showToast('Status antrean diperbarui.', 'success');
    },
    onError: (err) => {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Gagal memperbarui status antrean.',
        'error',
      );
    },
    onSettled: () => {
      setUpdatingId(null);
    },
  });

  const allBookings = query.data?.bookings ?? [];
  const activeBookings = useMemo(
    () => allBookings.filter((b) => ACTIVE_STATUSES.has(b.status)),
    [allBookings],
  );
  const historyBookings = useMemo(
    () => allBookings.filter((b) => !ACTIVE_STATUSES.has(b.status)),
    [allBookings],
  );
  const displayedBookings = tab === 'active' ? activeBookings : historyBookings;

  if (!canQueue) {
    return (
      <PlanGateCard
        title="Antrean Digital TV & Online Booking"
        planName="Bisnis"
        description="Kelola antrean walk-in dan booking online secara real-time lengkap dengan layar panggil TV di ruang tunggu."
        benefits={[
          'Link Booking Online cabang 24/7 siap dibagikan di bio & Google Maps',
          'Layar TV Antrean otomatis update nomor panggilan',
          '1-klik kirim antrean langsung ke halaman Kasir (POS)',
        ]}
        isOwner={me.user.baseRole === 'owner'}
      />
    );
  }

  const bookingLink = activeBranch ? `${window.location.origin}/book/${activeBranch.slug}` : '';
  const tvLink = activeBranch ? `/tv/${activeBranch.slug}` : '';

  async function handleCancelQueue(q: BookingRow) {
    const ok = await confirmDialog({
      title: `Batalkan Antrean #${q.queueNumber}?`,
      message: `Antrean atas nama ${q.customerName} akan ditandai dibatalkan dan dihapus dari layar tunggu TV.`,
      confirmLabel: 'Ya, Batalkan',
      tone: 'danger',
    });
    if (!ok) return;
    statusMutation.mutate({ id: q.id, status: 'cancelled' });
  }

  function handleSendToPos(q: BookingRow) {
    navigate('/pos', {
      state: {
        prefillQueue: {
          barberId: q.barberId,
          customerName: q.customerName,
          customerPhone: q.customerPhone,
          serviceId: q.serviceId,
        },
      },
    });
  }

  return (
    <div className="space-y-4">
      <PageActions
        actions={
          <Button
            size="md"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setWalkInOpen(true)}
          >
            + Walk-In
          </Button>
        }
      >
        {activeBranch && (
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/book/${activeBranch.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-3 text-xs font-semibold text-brand-800 transition hover:bg-brand-100"
            >
              Booking Online
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <CopyButton
              text={bookingLink}
              label="Salin Link"
              successMessage="Link Online Booking cabang disalin!"
            />
            <a
              href={tvLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-brand-900 px-3.5 text-xs font-semibold text-white transition hover:bg-stone-800"
            >
              <Tv className="h-4 w-4 text-amber-400" />
              TV Display
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        )}
      </PageActions>

      <FilterChips
        ariaLabel="Filter status antrean"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'active', label: 'Aktif', count: activeBookings.length },
          { value: 'history', label: 'Selesai / Batal', count: historyBookings.length },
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
      ) : displayedBookings.length === 0 ? (
        <EmptyState
          icon={<CalendarClock className="h-6 w-6" />}
          title={
            tab === 'active'
              ? 'Belum ada antrean aktif'
              : 'Belum ada antrean selesai atau dibatalkan'
          }
          description={
            tab === 'active'
              ? 'Tambahkan pelanggan walk-in atau bagikan link Booking Online cabang Anda.'
              : 'Riwayat antrean hari ini yang sudah selesai atau dibatalkan akan tampil di sini.'
          }
          action={
            tab === 'active' ? (
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => setWalkInOpen(true)}
              >
                + Tambah Walk-In
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
          {displayedBookings.map((q) => {
            const st = queueStatus(q.status);
            const rowBusy = statusMutation.isPending && updatingId === q.id;
            const canCheckout =
              me.user.baseRole !== 'owner' &&
              q.status !== 'cancelled' &&
              q.status !== 'no_show';

            return (
              <div
                key={q.id}
                className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-900 text-sm font-extrabold tabular-nums text-amber-400">
                    #{q.queueNumber}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-brand-900">
                        {q.customerName}
                      </span>
                      <Badge tone={q.source === 'online' ? 'brand' : 'neutral'}>
                        {q.source === 'online' ? 'Online' : 'Walk-In'}
                      </Badge>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-muted">
                      {q.bookingCode} · Jam {q.slotTime}
                      {q.serviceName ? ` · ${q.serviceName}` : ''}
                      {q.barberName ? ` · Barber: ${q.barberName}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {q.status === 'booked' && (
                    <Button
                      size="sm"
                      variant="outline"
                      loading={rowBusy}
                      disabled={rowBusy}
                      leftIcon={<UserCheck className="h-3.5 w-3.5" />}
                      onClick={() => statusMutation.mutate({ id: q.id, status: 'checked_in' })}
                    >
                      Check-In
                    </Button>
                  )}

                  {(q.status === 'booked' || q.status === 'checked_in') && (
                    <Button
                      size="sm"
                      variant="primary"
                      loading={rowBusy}
                      disabled={rowBusy}
                      leftIcon={<Play className="h-3.5 w-3.5" />}
                      onClick={() => statusMutation.mutate({ id: q.id, status: 'in_service' })}
                    >
                      Mulai Cukur
                    </Button>
                  )}

                  {q.status === 'in_service' && (
                    <Button
                      size="sm"
                      variant="success"
                      loading={rowBusy}
                      disabled={rowBusy}
                      leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                      onClick={() => statusMutation.mutate({ id: q.id, status: 'done' })}
                    >
                      Selesai
                    </Button>
                  )}

                  {canCheckout && (
                    <Button
                      size="sm"
                      variant={q.status === 'done' ? 'primary' : 'secondary'}
                      disabled={rowBusy}
                      rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                      onClick={() => handleSendToPos(q)}
                    >
                      Ke Kasir
                    </Button>
                  )}

                  {(q.status === 'booked' || q.status === 'checked_in') && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={rowBusy}
                      leftIcon={<XCircle className="h-3.5 w-3.5 text-danger" />}
                      onClick={() => void handleCancelQueue(q)}
                    >
                      Batal
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </Card>
      )}

      {/* Add Walk-In BottomSheet */}
      <BottomSheet
        open={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        title="Tambah Antrean Walk-In"
        description={activeBranch ? activeBranch.name : undefined}
        footer={
          <Button
            fullWidth
            size="lg"
            leftIcon={<Plus className="h-4 w-4" />}
            disabled={walkInName.trim().length < 2}
            loading={walkInMutation.isPending}
            onClick={() => walkInMutation.mutate()}
          >
            Masukkan ke Antrean
          </Button>
        }
      >
        <div className="space-y-3.5">
          <Input
            label="Nama Pelanggan"
            placeholder="Contoh: Budi Santoso"
            value={walkInName}
            onChange={(e) => setWalkInName(e.target.value)}
            autoFocus
          />
          <Input
            label="Nomor WhatsApp (opsional)"
            type="tel"
            inputMode="tel"
            placeholder="0812xxxx"
            value={walkInPhone}
            onChange={(e) => setWalkInPhone(e.target.value)}
          />
          <Select
            label="Layanan (opsional)"
            value={walkInServiceId}
            onChange={(e) => setWalkInServiceId(e.target.value)}
          >
            <option value="">-- Pilih di Kasir nanti --</option>
            {activeServices.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Select
            label="Request Barber (opsional)"
            value={walkInBarberId}
            onChange={(e) => setWalkInBarberId(e.target.value)}
          >
            <option value="">-- Barber siapa saja --</option>
            {activeBarbers.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </div>
      </BottomSheet>
    </div>
  );
}
