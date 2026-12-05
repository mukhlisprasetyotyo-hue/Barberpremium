import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, CheckCircle2, ShieldAlert, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FilterChips, SectionTitle } from '@/components/ui/FilterChips';
import { EmptyState, ErrorState, ListSkeleton, PlanGateCard } from '@/components/ui/StateViews';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { formatDateTimeId } from '@/lib/date';
import { approvalStatus, approvalType } from '@/lib/labels';
import type { MeResponse } from '@/stores/authStore';
import { confirmDialog, promptDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';

interface ApprovalRow {
  id: string;
  branchName: string;
  requestType: 'void_trx' | 'high_discount' | 'kasbon' | string;
  reason: string;
  requestedByName: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedByName: string | null;
  reviewNote: string | null;
  createdAt: string;
}

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

type ApprovalTab = 'pending' | 'history';

const REJECT_PRESETS = ['Tidak sesuai SOP', 'Data belum lengkap', 'Hubungi Owner'];

export function ApprovalsPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const canApprovals = me.subscription.features.in_app_approvals;
  const canReview = me.user.baseRole === 'owner' || me.user.baseRole === 'branch_manager';

  const [tab, setTab] = useState<ApprovalTab>('pending');
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  const approvalsQuery = useQuery({
    queryKey: ['approvals'],
    queryFn: () => apiFetch<{ approvals: ApprovalRow[] }>('/api/v1/approvals'),
    enabled: canApprovals,
  });

  const notifQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      apiFetch<{ notifications: NotificationRow[]; unreadCount: number }>('/api/v1/notifications'),
    enabled: canApprovals,
  });

  const reviewMutation = useMutation({
    mutationFn: ({
      id,
      decision,
      reviewNote,
    }: {
      id: string;
      decision: 'approved' | 'rejected';
      reviewNote?: string;
    }) =>
      apiFetch(`/api/v1/approvals/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, reviewNote }),
      }),
    onMutate: (vars) => setReviewingId(vars.id),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['approvals'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['payroll'] });
      showToast(
        vars.decision === 'approved'
          ? 'Permintaan disetujui & aksi otomatis dijalankan.'
          : 'Permintaan berhasil ditolak.',
        'success',
      );
    },
    onError: (err) => {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Gagal memproses approval.',
        'error',
      );
    },
    onSettled: () => setReviewingId(null),
  });

  const readAllMutation = useMutation({
    mutationFn: () => apiFetch('/api/v1/notifications/read-all', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      showToast('Semua notifikasi ditandai sudah dibaca.', 'success');
    },
    onError: (err) => {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Gagal memperbarui notifikasi.',
        'error',
      );
    },
  });

  const allApprovals = approvalsQuery.data?.approvals ?? [];
  const pendingList = useMemo(
    () => allApprovals.filter((r) => r.status === 'pending'),
    [allApprovals],
  );
  const historyList = useMemo(
    () => allApprovals.filter((r) => r.status !== 'pending'),
    [allApprovals],
  );
  const displayedApprovals = tab === 'pending' ? pendingList : historyList;

  if (!canApprovals) {
    return (
      <PlanGateCard
        title="Approval Jarak Jauh & Alert Anti-Fraud"
        planName="Bisnis"
        description="Kontrol persetujuan Void transaksi, Diskon besar, dan Kasbon dari mana saja tanpa perlu menitipkan PIN Owner ke kasir."
        benefits={[
          'ACC atau Tolak permintaan Void & Kasbon dalam 1 ketukan',
          'Notifikasi otomatis selisih kas tutup shift & diskon tinggi',
          'Seluruh jejak persetujuan tercatat permanen di Audit Log',
        ]}
        isOwner={me.user.baseRole === 'owner'}
      />
    );
  }

  async function handleApprove(req: ApprovalRow) {
    const typeLabel = approvalType(req.requestType).label;
    const ok = await confirmDialog({
      title: 'Setujui Permintaan Approval?',
      message:
        'Setelah disetujui, sistem akan langsung mengeksekusi aksi terkait secara otomatis dan mencatatnya di Audit Log.',
      details: [
        { label: 'Jenis', value: typeLabel },
        { label: 'Cabang', value: req.branchName },
        { label: 'Pemohon', value: req.requestedByName },
        { label: 'Alasan', value: req.reason },
      ],
      confirmLabel: 'Ya, Setujui',
      tone: 'brand',
    });
    if (!ok) return;
    reviewMutation.mutate({ id: req.id, decision: 'approved' });
  }

  async function handleReject(req: ApprovalRow) {
    const typeLabel = approvalType(req.requestType).label;
    const note = await promptDialog({
      title: 'Tolak Permintaan?',
      message: `Permintaan ${typeLabel} dari ${req.requestedByName} (${req.branchName}) akan ditolak.`,
      label: 'Catatan penolakan (opsional)',
      placeholder: 'Tulis alasan penolakan bila diperlukan…',
      minLength: 0,
      presets: REJECT_PRESETS,
      confirmLabel: 'Tolak Permintaan',
      tone: 'danger',
    });
    // CRITICAL: If user cancelled the dialog, note is null -> do NOT mutate!
    if (note === null) return;
    reviewMutation.mutate({
      id: req.id,
      decision: 'rejected',
      reviewNote: note || undefined,
    });
  }

  const notifications = notifQuery.data?.notifications ?? [];
  const unreadCount = notifQuery.data?.unreadCount ?? 0;

  return (
    <div className="space-y-6">
      {/* Approvals Queue Section */}
      <section className="space-y-3">
        <SectionTitle>Permintaan Approval</SectionTitle>

        <FilterChips
          ariaLabel="Filter status approval"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'pending', label: 'Menunggu', count: pendingList.length },
            { value: 'history', label: 'Riwayat', count: historyList.length },
          ]}
        />

        {approvalsQuery.isLoading ? (
          <ListSkeleton rows={3} />
        ) : approvalsQuery.isError ? (
          <ErrorState
            error={approvalsQuery.error}
            onRetry={() => void approvalsQuery.refetch()}
            retrying={approvalsQuery.isFetching}
          />
        ) : displayedApprovals.length === 0 ? (
          <EmptyState
            icon={<ShieldAlert className="h-6 w-6" />}
            title={
              tab === 'pending'
                ? 'Tidak ada permintaan menunggu'
                : 'Belum ada riwayat approval'
            }
            description={
              tab === 'pending'
                ? 'Semua pengajuan Void transaksi atau Kasbon sudah ditinjau.'
                : 'Riwayat permintaan yang telah disetujui atau ditolak akan tampil di sini.'
            }
          />
        ) : (
          <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
            {displayedApprovals.map((req) => {
              const typeInfo = approvalType(req.requestType);
              const statusInfo = approvalStatus(req.status);
              const isReviewingThis = reviewMutation.isPending && reviewingId === req.id;

              return (
                <div
                  key={req.id}
                  className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={typeInfo.tone}>{typeInfo.label}</Badge>
                      <Badge tone={statusInfo.tone}>{statusInfo.label}</Badge>
                      <span className="text-xs font-medium text-muted">
                        {req.branchName} · {formatDateTimeId(req.createdAt)}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-brand-900">
                      {req.requestedByName}: <span className="font-normal text-ink">“{req.reason}”</span>
                    </p>
                    {req.reviewedByName && (
                      <p className="text-xs text-muted">
                        Direview oleh <strong className="text-ink">{req.reviewedByName}</strong>
                        {req.reviewNote ? ` — ${req.reviewNote}` : ''}
                      </p>
                    )}
                  </div>

                  {canReview && req.status === 'pending' && (
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="success"
                        loading={isReviewingThis}
                        disabled={isReviewingThis}
                        leftIcon={<CheckCircle2 className="h-4 w-4" />}
                        onClick={() => void handleApprove(req)}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        loading={isReviewingThis}
                        disabled={isReviewingThis}
                        leftIcon={<XCircle className="h-4 w-4 text-danger" />}
                        onClick={() => void handleReject(req)}
                      >
                        Tolak
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </Card>
        )}
      </section>

      {/* Notifications & Anti-Fraud Alerts */}
      <section className="space-y-3">
        <SectionTitle
          right={
            unreadCount > 0 ? (
              <Button
                size="sm"
                variant="ghost"
                loading={readAllMutation.isPending}
                leftIcon={<CheckCheck className="h-4 w-4" />}
                onClick={() => readAllMutation.mutate()}
              >
                Tandai Semua Dibaca ({unreadCount})
              </Button>
            ) : undefined
          }
        >
          Notifikasi & Alert Anti-Fraud
        </SectionTitle>

        {notifQuery.isLoading ? (
          <ListSkeleton rows={3} />
        ) : notifQuery.isError ? (
          <ErrorState
            error={notifQuery.error}
            onRetry={() => void notifQuery.refetch()}
            retrying={notifQuery.isFetching}
          />
        ) : notifications.length === 0 ? (
          <EmptyState
            icon={<Bell className="h-6 w-6" />}
            title="Belum ada notifikasi"
            description="Peringatan anti-fraud, stok menipis, dan booking baru akan muncul di sini."
          />
        ) : (
          <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
            {notifications.map((n) => (
              <div
                key={n.id}
                className={`p-4 ${n.isRead ? 'bg-white' : 'bg-brand-50/50'}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {!n.isRead && <span className="h-2 w-2 shrink-0 rounded-full bg-brand-600" />}
                    <p className="text-sm font-bold text-brand-900">{n.title}</p>
                  </div>
                  <span className="text-xs text-muted">{formatDateTimeId(n.createdAt)}</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-ink">{n.body}</p>
              </div>
            ))}
          </Card>
        )}
      </section>
    </div>
  );
}
