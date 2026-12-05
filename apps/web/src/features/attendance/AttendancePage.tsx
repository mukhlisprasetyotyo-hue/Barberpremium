import { useQuery } from '@tanstack/react-query';
import { Camera, MapPin } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { FilterChips, PageActions, SectionTitle } from '@/components/ui/FilterChips';
import { SearchInput } from '@/components/ui/SearchInput';
import {
  EmptyState,
  ErrorState,
  ListSkeleton,
  PlanGateCard,
  StatSkeleton,
} from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/apiClient';
import { formatDateTimeId, formatTimeId } from '@/lib/date';
import { attendanceStatus } from '@/lib/labels';
import { type MeResponse, useAuthStore } from '@/stores/authStore';

interface AttRow {
  id: string;
  barberName: string;
  branchName: string;
  attendanceDate: string;
  clockInAt: string;
  clockOutAt: string | null;
  clockInDistanceM: number | null;
  status: string;
}

type RadiusFilter = 'all' | 'in_range' | 'out_of_range';

export function AttendancePage({ me }: { me: MeResponse }) {
  const activeBranchId = useAuthStore((s) => s.session?.activeBranchId) ?? me.branches[0]?.id ?? '';
  const canAttendance = me.subscription.features.barber_gps_attendance;

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<RadiusFilter>('all');

  const query = useQuery({
    queryKey: ['attendance', activeBranchId],
    queryFn: () =>
      apiFetch<{ attendances: AttRow[]; selfieRetentionDays: number }>(
        `/api/v1/attendance${activeBranchId ? `?branchId=${activeBranchId}` : ''}`,
      ),
    enabled: canAttendance,
  });

  const allAttendances = query.data?.attendances ?? [];
  const retentionDays = query.data?.selfieRetentionDays ?? 30;

  const stats = useMemo(() => {
    const total = allAttendances.length;
    const onDuty = allAttendances.filter((a) => !a.clockOutAt).length;
    const outOfRange = allAttendances.filter((a) => a.status === 'out_of_range').length;
    return { total, onDuty, outOfRange };
  }, [allAttendances]);

  const filteredAttendances = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allAttendances.filter((a) => {
      if (filter === 'out_of_range' && a.status !== 'out_of_range') return false;
      if (filter === 'in_range' && a.status === 'out_of_range') return false;
      if (!q) return true;
      return (
        a.barberName.toLowerCase().includes(q) || a.branchName.toLowerCase().includes(q)
      );
    });
  }, [allAttendances, filter, search]);

  if (!canAttendance) {
    return (
      <PlanGateCard
        title="Absensi Selfie & Geofencing GPS Barber"
        planName="Bisnis"
        description="Pastikan kehadiran capster tercatat akurat dengan verifikasi koordinat radius GPS cabang dan foto selfie."
        benefits={[
          'Validasi jarak GPS barber terhadap titik koordinat cabang',
          'Rekam jam masuk (clock-in) dan jam pulang (clock-out) real-time',
          'Pembersihan foto selfie otomatis agar penyimpanan tetap hemat',
        ]}
        isOwner={me.user.baseRole === 'owner'}
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      {query.isLoading ? (
        <StatSkeleton count={3} className="sm:grid-cols-3" />
      ) : !query.isError ? (
        <div className="grid grid-cols-3 gap-2.5">
          <Card className="space-y-0.5 p-3.5">
            <span className="text-[11px] font-semibold text-muted">Total Catatan</span>
            <p className="text-xl font-extrabold tabular-nums text-brand-900">{stats.total}</p>
          </Card>
          <Card className="space-y-0.5 p-3.5">
            <span className="text-[11px] font-semibold text-muted">Sedang Bertugas</span>
            <p className="text-xl font-extrabold tabular-nums text-success">{stats.onDuty}</p>
          </Card>
          <Card className="space-y-0.5 p-3.5">
            <span className="text-[11px] font-semibold text-muted">Luar Radius GPS</span>
            <p
              className={`text-xl font-extrabold tabular-nums ${
                stats.outOfRange > 0 ? 'text-warning' : 'text-brand-900'
              }`}
            >
              {stats.outOfRange}
            </p>
          </Card>
        </div>
      ) : null}

      <PageActions
        actions={
          <Badge tone="neutral" className="tabular-nums">
            <Camera className="h-3.5 w-3.5 text-muted" />
            Retensi selfie: {retentionDays} hari
          </Badge>
        }
      >
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Cari nama barber…"
        />
      </PageActions>

      <FilterChips
        options={[
          { value: 'all', label: 'Semua', count: allAttendances.length },
          {
            value: 'in_range',
            label: 'Dalam Radius',
            count: allAttendances.length - stats.outOfRange,
          },
          { value: 'out_of_range', label: 'Luar Radius', count: stats.outOfRange },
        ]}
        value={filter}
        onChange={setFilter}
        ariaLabel="Filter status radius GPS"
      />

      <div className="space-y-2.5">
        <SectionTitle>Riwayat Kehadiran Barber</SectionTitle>

        {query.isLoading ? (
          <ListSkeleton rows={4} />
        ) : query.isError ? (
          <ErrorState
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : allAttendances.length === 0 ? (
          <EmptyState
            icon={<MapPin className="h-6 w-6" />}
            title="Belum ada catatan absensi"
            description="Catatan hadir barber yang melakukan clock-in melalui Portal Barber akan tampil di sini."
          />
        ) : filteredAttendances.length === 0 ? (
          <EmptyState
            icon={<MapPin className="h-6 w-6" />}
            title="Data absensi tidak ditemukan"
            description="Coba ubah filter radius atau kata kunci pencarian barber."
          />
        ) : (
          <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
            {filteredAttendances.map((a) => {
              const statusDef = attendanceStatus(a.status);
              return (
                <div
                  key={a.id}
                  className="flex flex-col justify-between gap-2 p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-brand-900">{a.barberName}</span>
                      <Badge tone={statusDef.tone}>{statusDef.label}</Badge>
                      {!a.clockOutAt && <Badge tone="brand">Bertugas</Badge>}
                      <span className="text-xs text-muted">• {a.branchName}</span>
                    </div>
                    <p className="mt-1 text-xs tabular-nums text-muted">
                      Masuk: <strong className="font-medium text-ink">{formatDateTimeId(a.clockInAt)}</strong>
                      {a.clockOutAt ? (
                        <>
                          {' '}
                          • Pulang:{' '}
                          <strong className="font-medium text-ink">
                            {formatTimeId(a.clockOutAt)}
                          </strong>
                        </>
                      ) : (
                        ' • Belum clock-out'
                      )}
                    </p>
                  </div>

                  {a.clockInDistanceM !== null && (
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold tabular-nums text-muted">
                      <MapPin className="h-3.5 w-3.5 text-brand-600" />
                      {a.clockInDistanceM} m dari cabang
                    </span>
                  )}
                </div>
              );
            })}
          </Card>
        )}
      </div>
    </div>
  );
}
