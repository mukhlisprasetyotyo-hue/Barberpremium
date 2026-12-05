import { formatRupiah } from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarClock,
  Camera,
  CheckCircle2,
  Clock,
  MapPin,
  RefreshCw,
  Scissors,
  Trash2,
  Wallet,
} from 'lucide-react';
import { type ChangeEvent, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState, PlanGateCard } from '@/components/ui/StateViews';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { formatDateLongId, formatTimeId } from '@/lib/date';
import { compressImageToDataUrl } from '@/lib/image';
import { attendanceStatus, queueStatus } from '@/lib/labels';
import { confirmDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';

interface BarberPortalRes {
  barber: {
    id: string;
    name: string;
    homeBranchId: string;
    branchName: string;
    baseSalary: number;
  };
  stats: {
    todayTrxCount: number;
    todayCommission: number;
    monthTrxCount: number;
    monthCommission: number;
    unpaidKasbon: number;
    unpaidBonusTip: number;
  };
  todayAttendance: {
    id: string;
    clockInAt: string;
    clockOutAt: string | null;
    clockInDistanceM: number | null;
    status: string;
  } | null;
  todayQueue: Array<{
    id: string;
    queueNumber: number;
    customerName: string;
    serviceName: string | null;
    slotTime: string;
    status: string;
  }>;
}

interface GpsTroubleState {
  title: string;
  detail: string;
  canRetry: boolean;
}

function isInsecureNonLocalOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return !window.isSecureContext && host !== 'localhost' && host !== '127.0.0.1';
}

export function BarberPortalPage() {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const [selfieDataUrl, setSelfieDataUrl] = useState<string | null>(null);
  const [compressingSelfie, setCompressingSelfie] = useState(false);
  const [locating, setLocating] = useState(false);
  const [gpsTrouble, setGpsTrouble] = useState<GpsTroubleState | null>(null);

  const query = useQuery({
    queryKey: ['barber-portal', 'me'],
    queryFn: () => apiFetch<BarberPortalRes>('/api/v1/barber-portal/me'),
    refetchInterval: 30_000,
    retry: false,
  });

  const clockInMutation = useMutation({
    mutationFn: (coords: { latitude: number; longitude: number }) =>
      apiFetch<{ withinGeofence: boolean; attendance: { clockInDistanceM: number | null } }>(
        '/api/v1/barber-portal/clock-in',
        {
          method: 'POST',
          body: JSON.stringify({
            branchId: query.data!.barber.homeBranchId,
            latitude: coords.latitude,
            longitude: coords.longitude,
            photoDataUrl: selfieDataUrl,
          }),
        },
      ),
    onSuccess: (res) => {
      setSelfieDataUrl(null);
      setGpsTrouble(null);
      void queryClient.invalidateQueries({ queryKey: ['barber-portal'] });
      showToast(
        res.withinGeofence
          ? 'Absensi masuk berhasil (dalam radius GPS cabang)!'
          : `Absensi tercatat di luar radius GPS (${res.attendance.clockInDistanceM ?? 0}m).`,
        res.withinGeofence ? 'success' : 'info',
      );
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Clock-in gagal.', 'error');
    },
  });

  const clockOutMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/barber-portal/clock-out', {
        method: 'POST',
        body: JSON.stringify({ photoDataUrl: selfieDataUrl }),
      }),
    onSuccess: () => {
      setSelfieDataUrl(null);
      void queryClient.invalidateQueries({ queryKey: ['barber-portal'] });
      showToast('Absensi pulang (Clock-Out) berhasil dicatat!', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Clock-out gagal.', 'error');
    },
  });

  async function handleSelfieSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCompressingSelfie(true);
    try {
      const dataUrl = await compressImageToDataUrl(file, { maxSize: 800, quality: 0.75 });
      setSelfieDataUrl(dataUrl);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memproses foto selfie.', 'error');
    } finally {
      setCompressingSelfie(false);
    }
  }

  function handleClockIn() {
    if (isInsecureNonLocalOrigin()) {
      setGpsTrouble({
        title: 'Koneksi HTTPS Diperlukan untuk GPS',
        detail:
          'Browser HP memblokir sensor GPS pada koneksi HTTP biasa (selain localhost). Buka aplikasi melalui alamat HTTPS resmi agar absen lokasi dapat berjalan.',
        canRetry: false,
      });
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsTrouble({
        title: 'Perangkat Tidak Mendukung Geolocation',
        detail:
          'Browser atau perangkat ini tidak menyediakan sensor lokasi GPS. Gunakan browser modern (Chrome / Safari) di smartphone Anda.',
        canRetry: false,
      });
      return;
    }

    setGpsTrouble(null);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setGpsTrouble(null);
        clockInMutation.mutate({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        });
      },
      (err) => {
        setLocating(false);
        if (err.code === 1) {
          setGpsTrouble({
            title: 'Izin lokasi ditolak',
            detail:
              'Aktifkan izin Lokasi (Location) untuk situs ini di pengaturan browser HP Anda, lalu ketuk Coba Lagi.',
            canRetry: true,
          });
        } else if (err.code === 2) {
          setGpsTrouble({
            title: 'Sinyal GPS tidak tersedia',
            detail:
              'Pastikan fitur Lokasi / GPS perangkat menyala dan Anda berada di area yang terjangkau sinyal.',
            canRetry: true,
          });
        } else if (err.code === 3) {
          setGpsTrouble({
            title: 'Waktu pencarian GPS habis',
            detail:
              'Pencarian titik koordinat membutuhkan waktu terlalu lama. Pindah mendekati pintu/area terbuka lalu coba lagi.',
            canRetry: true,
          });
        } else {
          setGpsTrouble({
            title: 'Gagal membaca titik lokasi GPS',
            detail: 'Periksa pengaturan lokasi perangkat Anda lalu ulangi absen.',
            canRetry: true,
          });
        }
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 },
    );
  }

  async function handleClockOut() {
    const ok = await confirmDialog({
      title: 'Clock-Out Pulang Sekarang?',
      message: 'Pastikan jam kerja hari ini sudah selesai sebelum mencatat absen pulang.',
      confirmLabel: 'Ya, Clock-Out',
      tone: 'warning',
    });
    if (!ok) return;
    clockOutMutation.mutate();
  }

  if (query.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-52 animate-pulse bg-brand-900" />
        <div className="mx-auto max-w-3xl space-y-3 px-4">
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (query.isError || !query.data) {
    const apiErr = query.error instanceof ApiRequestError ? query.error : null;

    if (apiErr?.code === 'BARBER_PROFILE_UNLINKED') {
      return (
        <div className="mx-auto max-w-lg px-4 py-8">
          <EmptyState
            icon={<Scissors className="h-6 w-6" />}
            title="Profil Barber Belum Ditautkan"
            description="Akun login ini belum ditautkan ke profil capster aktif. Minta Pemilik atau Kepala Cabang menautkan akun Anda di menu Tim & Akses."
          />
        </div>
      );
    }

    if (apiErr?.code === 'FEATURE_NOT_AVAILABLE') {
      return (
        <div className="mx-auto max-w-lg px-4 py-8">
          <PlanGateCard
            title="Portal Mandiri Barber"
            planName="Bisnis"
            isOwner={false}
            description="Absensi selfie & GPS, pantau komisi harian real-time, serta daftar antrean barber tersedia mulai Paket Bisnis."
          />
        </div>
      );
    }

    return (
      <div className="mx-auto max-w-lg px-4 py-8">
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </div>
    );
  }

  const { barber, stats, todayAttendance, todayQueue } = query.data;
  const todayStr = formatDateLongId();
  const insecureOrigin = isInsecureNonLocalOrigin();
  const attStatusBadge = todayAttendance ? attendanceStatus(todayAttendance.status) : null;

  return (
    <div>
      {/* Dark Barbershop Hero — matching barber-suite-final */}
      <header
        style={{ paddingTop: 'var(--header-safe-pad, env(safe-area-inset-top, 0px))' }}
        className="bg-brand-900 text-white"
      >
        <div className="barber-stripe h-1" />
        <div className="mx-auto max-w-3xl px-4 pb-6 pt-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-stone-400">{todayStr}</p>
              <h1 className="font-display truncate text-xl font-bold">Halo, {barber.name}</h1>
              <p className="mt-0.5 flex items-center gap-1 text-xs text-stone-300">
                <MapPin className="h-3.5 w-3.5 text-amber-400" />
                {barber.branchName}
              </p>
            </div>
            {todayAttendance ? (
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  todayAttendance.clockOutAt
                    ? 'bg-white/10 text-stone-300'
                    : 'bg-emerald-500/20 text-emerald-300'
                }`}
              >
                {todayAttendance.clockOutAt ? 'Selesai Shift' : 'Bertugas'}
              </span>
            ) : (
              <span className="shrink-0 rounded-full bg-amber-400/20 px-2.5 py-1 text-[11px] font-bold text-amber-300">
                Belum Absen
              </span>
            )}
          </div>

          <div className="mt-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-400">
              Komisi Hari Ini
            </p>
            <p className="mt-1 font-extrabold tabular-nums text-4xl tracking-tight">
              {formatRupiah(stats.todayCommission)}
            </p>
            <p className="mt-1 text-xs text-stone-400">
              {stats.todayTrxCount} pelanggan dilayani hari ini
            </p>
          </div>

          {/* Month summary pill inside hero */}
          <div className="mt-4 flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                Komisi Bulan Ini
              </p>
              <p className="font-extrabold tabular-nums text-lg text-emerald-300">
                {formatRupiah(stats.monthCommission)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                Total Potong
              </p>
              <p className="font-bold tabular-nums text-lg text-white">{stats.monthTrxCount}×</p>
            </div>
          </div>
        </div>
      </header>

      {/* Mobile Body */}
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        {/* Absensi Selfie & GPS Card */}
        <Card className="space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-900 text-amber-400">
                <MapPin className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-brand-900">Absensi Selfie & GPS</h2>
                <p className="text-[11px] text-muted">
                  {todayAttendance
                    ? `Masuk ${formatTimeId(todayAttendance.clockInAt)}${
                        todayAttendance.clockOutAt
                          ? ` · Pulang ${formatTimeId(todayAttendance.clockOutAt)}`
                          : ''
                      }${
                        todayAttendance.clockInDistanceM !== null
                          ? ` · ${todayAttendance.clockInDistanceM}m dari titik cabang`
                          : ''
                      }`
                    : 'Ambil selfie lalu ketuk Clock-In di area cabang'}
                </p>
              </div>
            </div>

            {attStatusBadge && <Badge tone={attStatusBadge.tone}>{attStatusBadge.label}</Badge>}
          </div>

          {/* Proactive HTTPS requirement banner on non-secure mobile origins before clock-in */}
          {!todayAttendance && insecureOrigin && !gpsTrouble && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <p className="font-bold">Akses HTTPS Diperlukan untuk GPS</p>
                <p className="mt-0.5 text-[11px] text-amber-800/90">
                  Browser smartphone mewajibkan koneksi aman <strong>HTTPS</strong> (atau{' '}
                  <code>localhost</code>) untuk mengakses sensor lokasi GPS saat Clock-In.
                </p>
              </div>
            </div>
          )}

          {/* Detailed GPS Error / Troubleshooting Card */}
          {gpsTrouble && (
            <div
              role="alert"
              className="space-y-2.5 rounded-xl border border-red-200 bg-red-50/70 p-3 text-xs"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                <div>
                  <p className="font-bold text-red-900">{gpsTrouble.title}</p>
                  <p className="mt-0.5 text-[11px] text-red-800/90">{gpsTrouble.detail}</p>
                </div>
              </div>
              {gpsTrouble.canRetry && (
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                  loading={locating}
                  onClick={handleClockIn}
                >
                  Coba Lagi GPS
                </Button>
              )}
            </div>
          )}

          {selfieDataUrl && (
            <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-2.5">
              <img
                src={selfieDataUrl}
                alt="Pratinjau selfie"
                className="h-14 w-14 shrink-0 rounded-xl object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1 text-xs font-bold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> Foto Selfie Terkompresi Siap
                </p>
                <p className="text-[11px] text-muted">Lanjutkan dengan tombol absen di bawah.</p>
              </div>
              <button
                type="button"
                onClick={() => setSelfieDataUrl(null)}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-danger transition hover:bg-red-50 active:scale-95"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hapus
              </button>
            </div>
          )}

          {(!todayAttendance || !todayAttendance.clockOutAt) && (
            <div className="grid gap-2 sm:grid-cols-2">
              <label
                className={`flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 text-sm font-semibold text-ink transition hover:bg-stone-50 active:scale-[0.98] ${
                  compressingSelfie ? 'pointer-events-none opacity-60' : ''
                }`}
              >
                <Camera className="h-4 w-4 text-brand-600" />
                <span>
                  {compressingSelfie
                    ? 'Memproses Foto...'
                    : selfieDataUrl
                      ? 'Ulangi Selfie'
                      : 'Ambil Foto Selfie'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  capture="user"
                  className="hidden"
                  disabled={compressingSelfie}
                  onChange={(e) => void handleSelfieSelect(e)}
                />
              </label>

              {!todayAttendance ? (
                <Button
                  size="md"
                  fullWidth
                  leftIcon={<Clock className="h-4 w-4" />}
                  disabled={compressingSelfie}
                  loading={locating || clockInMutation.isPending}
                  onClick={handleClockIn}
                >
                  Clock-In Sekarang
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="md"
                  fullWidth
                  leftIcon={<Clock className="h-4 w-4 text-amber-400" />}
                  disabled={compressingSelfie}
                  loading={clockOutMutation.isPending}
                  onClick={() => void handleClockOut()}
                >
                  Clock-Out Pulang
                </Button>
              )}
            </div>
          )}

          <p className="text-[11px] text-muted">
            Foto selfie otomatis dibersihkan dari server setelah 30 hari; riwayat absensi tetap
            tersimpan.
          </p>
        </Card>

        {/* Financial MiniStats (2-column mobile grid) */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          <Card className="p-3.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">
              Kasbon Aktif
            </p>
            <p className="mt-1 font-extrabold tabular-nums text-base text-danger">
              {formatRupiah(stats.unpaidKasbon)}
            </p>
            <p className="text-[11px] text-muted">Potongan payroll</p>
          </Card>

          <Card className="border-emerald-200 bg-emerald-50/50 p-3.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-800">
              Bonus & Tip
            </p>
            <p className="mt-1 font-extrabold tabular-nums text-base text-emerald-700">
              {formatRupiah(stats.unpaidBonusTip)}
            </p>
            <p className="text-[11px] text-muted">Belum dicairkan</p>
          </Card>

          <Card className="col-span-2 p-3.5 sm:col-span-1">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                  Gaji Pokok
                </p>
                <p className="mt-1 font-extrabold tabular-nums text-base text-brand-900">
                  {formatRupiah(barber.baseSalary)}
                </p>
              </div>
              <Wallet className="h-5 w-5 text-brand-600" />
            </div>
          </Card>
        </div>

        {/* Today's Queue for This Barber */}
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-brand-900">
            <CalendarClock className="h-4 w-4 text-brand-600" />
            Antrean & Booking Anda Hari Ini
          </h2>

          {todayQueue.length === 0 ? (
            <Card className="py-8 text-center">
              <p className="text-sm font-semibold text-brand-900">Belum ada antrean khusus</p>
              <p className="mt-0.5 text-xs text-muted">
                Antrean booking pelanggan untuk Anda akan tampil di sini otomatis.
              </p>
            </Card>
          ) : (
            <div className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
              {todayQueue.map((q) => {
                const st = queueStatus(q.status);
                return (
                  <div key={q.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-900 font-mono text-sm font-extrabold text-amber-400">
                        #{q.queueNumber}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-brand-900">
                          {q.customerName}
                        </p>
                        <p className="truncate text-xs text-muted">
                          {q.serviceName ?? 'Potong Rambut'} · Jam {q.slotTime}
                        </p>
                      </div>
                    </div>
                    <Badge tone={st.tone} className="shrink-0">
                      {st.label}
                    </Badge>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
