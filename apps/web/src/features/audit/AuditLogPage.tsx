import { useQuery } from '@tanstack/react-query';
import { Download, Lock, Shield } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FilterChips, PageActions, SectionTitle } from '@/components/ui/FilterChips';
import { Modal } from '@/components/ui/Modal';
import { SearchInput } from '@/components/ui/SearchInput';
import {
  AccessDeniedState,
  describeError,
  EmptyState,
  ErrorState,
  ListSkeleton,
  PlanGateCard,
} from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/apiClient';
import { formatDateTimeId, getLocalTodayIso } from '@/lib/date';
import { auditActionLabel, roleLabel } from '@/lib/labels';
import { type MeResponse, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';

interface AuditRow {
  id: string;
  action: string;
  actorRole: string;
  branchName: string | null;
  summary: string;
  createdAt: string;
}

type AuditCategory = 'all' | 'trx' | 'shift' | 'stock' | 'access';

const CATEGORY_OPTIONS: Array<{ value: AuditCategory; label: string }> = [
  { value: 'all', label: 'Semua' },
  { value: 'trx', label: 'Transaksi & Void' },
  { value: 'shift', label: 'Shift & Kas' },
  { value: 'stock', label: 'Stok' },
  { value: 'access', label: 'Akses & Tim' },
];

function matchesAuditCategory(action: string, category: AuditCategory): boolean {
  if (category === 'all') return true;
  const a = action.toLowerCase();
  if (category === 'trx') {
    return a.includes('transaction') || a.includes('void') || a.includes('discount') || a.includes('price');
  }
  if (category === 'shift') {
    return (
      a.includes('shift') ||
      a.includes('expense') ||
      a.includes('cash') ||
      a.includes('payroll') ||
      a.includes('settlement') ||
      a.includes('adjustment')
    );
  }
  if (category === 'stock') {
    return (
      a.includes('stock') ||
      a.includes('opname') ||
      a.includes('restock') ||
      a.includes('product') ||
      a.includes('transfer') ||
      a.includes('consumable')
    );
  }
  return (
    a.includes('user') ||
    a.includes('role') ||
    a.includes('password') ||
    a.includes('login') ||
    a.includes('tenant') ||
    a.includes('branch') ||
    a.includes('billing') ||
    a.includes('bms')
  );
}

export function AuditLogPage({ me }: { me: MeResponse }) {
  const showToast = useUiStore((s) => s.showToast);
  const accessToken = useAuthStore((s) => s.session?.accessToken);

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<AuditCategory>('all');
  const [exporting, setExporting] = useState(false);
  const [exportGateOpen, setExportGateOpen] = useState(false);

  const canExport = me.subscription.features.audit_export;
  const isAllowedRole =
    me.user.baseRole !== 'cashier' && me.user.baseRole !== 'barber';

  const query = useQuery({
    queryKey: ['audit'],
    queryFn: () => apiFetch<{ logs: AuditRow[]; retentionDays: number }>('/api/v1/audit'),
    enabled: isAllowedRole,
  });

  async function handleExportCsv() {
    if (!canExport) {
      setExportGateOpen(true);
      return;
    }
    setExporting(true);
    try {
      const res = await fetch('/api/v1/audit/export', {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(
          errBody?.error?.message ?? `Gagal mengunduh Audit Log (HTTP ${res.status}).`,
        );
      }
      const csv = await res.text();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `barbersuite-audit-log-${getLocalTodayIso()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Audit Log CSV berhasil diunduh.', 'success');
    } catch (err) {
      showToast(describeError(err, 'Gagal mengekspor Audit Log.'), 'error');
    } finally {
      setExporting(false);
    }
  }

  const allLogs = query.data?.logs ?? [];
  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allLogs.filter((log) => {
      if (!matchesAuditCategory(log.action, category)) return false;
      if (!q) return true;
      const actionReadable = auditActionLabel(log.action).toLowerCase();
      const roleReadable = roleLabel(log.actorRole).toLowerCase();
      return (
        log.summary.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        actionReadable.includes(q) ||
        roleReadable.includes(q) ||
        (log.branchName ? log.branchName.toLowerCase().includes(q) : false)
      );
    });
  }, [allLogs, category, search]);

  if (!isAllowedRole) {
    return <AccessDeniedState />;
  }

  return (
    <div className="space-y-5">
      <PageActions
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {query.data && (
              <Badge tone="brand" className="tabular-nums">
                Retensi:{' '}
                {query.data.retentionDays === -1
                  ? 'Unlimited'
                  : `${query.data.retentionDays} Hari`}
              </Badge>
            )}
            {canExport ? (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Download className="h-4 w-4" />}
                loading={exporting}
                disabled={allLogs.length === 0}
                onClick={() => void handleExportCsv()}
              >
                Export CSV
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Lock className="h-3.5 w-3.5 text-amber-600" />}
                onClick={() => setExportGateOpen(true)}
              >
                Export CSV (Enterprise)
              </Button>
            )}
          </div>
        }
      >
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Cari aktivitas, peran pelaku, atau cabang…"
        />
      </PageActions>

      <FilterChips
        options={CATEGORY_OPTIONS}
        value={category}
        onChange={setCategory}
        ariaLabel="Filter kategori audit log"
      />

      <div className="space-y-2.5">
        <SectionTitle
          right={
            allLogs.length > 0 ? (
              <span className="text-xs font-semibold tabular-nums text-muted">
                {filteredLogs.length} aktivitas
              </span>
            ) : undefined
          }
        >
          Jejak Aktivitas Sensitif
        </SectionTitle>

        {query.isLoading ? (
          <ListSkeleton rows={5} />
        ) : query.isError ? (
          <ErrorState
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : allLogs.length === 0 ? (
          <EmptyState
            icon={<Shield className="h-6 w-6" />}
            title="Belum ada log aktivitas"
            description="Setiap void transaksi, buka/tutup shift, opname stok, dan perubahan akses akan tercatat otomatis."
          />
        ) : filteredLogs.length === 0 ? (
          <EmptyState
            icon={<Shield className="h-6 w-6" />}
            title="Log tidak ditemukan"
            description="Tidak ada aktivitas yang cocok dengan filter kategori atau kata kunci pencarian."
          />
        ) : (
          <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
            {filteredLogs.map((log) => {
              const isAlertAction =
                log.action.includes('void') ||
                log.action.includes('variance') ||
                log.action.includes('delete');
              return (
                <div key={log.id} className="flex items-start gap-3 p-4">
                  <div
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      isAlertAction
                        ? 'bg-red-50 text-danger'
                        : 'bg-brand-100/70 text-brand-700'
                    }`}
                  >
                    <Shield className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={isAlertAction ? 'danger' : 'neutral'}>
                          {auditActionLabel(log.action)}
                        </Badge>
                        <Badge tone="brand">{roleLabel(log.actorRole)}</Badge>
                        {log.branchName && (
                          <span className="text-xs font-medium text-muted">
                            • {log.branchName}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-medium tabular-nums text-muted">
                        {formatDateTimeId(log.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs font-medium leading-relaxed text-ink">{log.summary}</p>
                  </div>
                </div>
              );
            })}
          </Card>
        )}
      </div>

      {/* Modal: Export CSV Enterprise Plan Gate */}
      <Modal
        open={exportGateOpen}
        onClose={() => setExportGateOpen(false)}
        title="Fitur Paket Enterprise"
      >
        <PlanGateCard
          title="Export CSV Penuh Audit Log"
          planName="Enterprise"
          description="Unduh seluruh jejak audit sensitif tanpa batas untuk keperluan pemeriksaan internal franchise dan pembukuan."
          benefits={[
            'Unduh seluruh rekaman Audit Log ke format CSV standar',
            'Retensi jejak aktivitas lebih panjang untuk audit berkala',
            'Termasuk Custom Role Granular & Transfer Stok Antar Cabang',
          ]}
          isOwner={me.user.baseRole === 'owner'}
          className="!border-0 !p-0 !shadow-none"
        />
      </Modal>
    </div>
  );
}
