import { useQuery } from '@tanstack/react-query';
import { Maximize2, Minimize2, RefreshCw, Scissors, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { formatDateLongId, getLocalTimeHm } from '@/lib/date';

interface TvBoardRes {
  brandName: string;
  branchName: string;
  date: string;
  nowServing: Array<{
    id: string;
    queueNumber: number;
    customerName: string;
    barberName: string | null;
    serviceName: string | null;
  }>;
  waitingList: Array<{
    id: string;
    queueNumber: number;
    customerName: string;
    slotTime: string;
    source: string;
  }>;
  completedCount: number;
}

export function TvQueueDisplayPage() {
  const { slug = '' } = useParams();
  const [clockHm, setClockHm] = useState(() => getLocalTimeHm());
  const [isFullscreen, setIsFullscreen] = useState(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false,
  );

  useEffect(() => {
    const id = setInterval(() => {
      setClockHm(getLocalTimeHm());
    }, 1_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore if browser/TV WebView blocks programmatic fullscreen
    }
  }

  const query = useQuery({
    queryKey: ['public-tv', slug],
    queryFn: () => apiFetch<TvBoardRes>(`/api/v1/public/tv/${slug}`, { skipAuth: true }),
    refetchInterval: 5_000,
    enabled: Boolean(slug),
  });

  // Initial dark skeleton before first payload arrives
  if (!query.data && query.isLoading) {
    return (
      <div className="flex min-h-screen flex-col bg-brand-900 text-white lg:h-screen lg:overflow-hidden">
        <div className="barber-stripe h-1 w-full shrink-0" />
        <header className="flex shrink-0 items-center justify-between border-b border-white/10 px-6 py-4 xl:px-8 xl:py-5">
          <div className="flex items-center gap-4">
            <div className="h-12 w-12 animate-pulse rounded-2xl bg-white/10" />
            <div className="space-y-2">
              <div className="h-6 w-48 animate-pulse rounded-lg bg-white/10" />
              <div className="h-4 w-32 animate-pulse rounded-lg bg-white/10" />
            </div>
          </div>
          <div className="h-12 w-40 animate-pulse rounded-2xl bg-white/10" />
        </header>
        <main className="grid min-h-0 flex-1 gap-6 p-6 lg:grid-cols-2 xl:gap-8 xl:p-8">
          <div className="space-y-4 rounded-3xl border border-white/10 bg-white/5 p-6">
            <div className="h-5 w-44 animate-pulse rounded-lg bg-white/10" />
            <div className="h-24 animate-pulse rounded-2xl bg-white/10" />
            <div className="h-24 animate-pulse rounded-2xl bg-white/10" />
          </div>
          <div className="space-y-4 rounded-3xl border border-white/10 bg-white/5 p-6">
            <div className="h-5 w-48 animate-pulse rounded-lg bg-white/10" />
            <div className="grid gap-3 xl:grid-cols-2">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="h-20 animate-pulse rounded-2xl bg-white/10" />
              ))}
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Only show full-screen error when no cached board data exists yet
  if (!query.data && query.isError) {
    return (
      <div className="flex min-h-screen flex-col bg-brand-900 text-white">
        <div className="barber-stripe h-1 w-full" />
        <div className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center px-6 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-black text-amber-400 ring-1 ring-amber-400/30">
            <Scissors className="h-7 w-7" />
          </div>
          <h1 className="font-display text-2xl font-bold">Layar Antrean Tidak Tersedia</h1>
          <p className="mt-2 text-sm text-stone-400">
            {query.error instanceof ApiRequestError
              ? query.error.message
              : 'Tidak dapat memuat layar antrean TV. Periksa koneksi internet atau tautan cabang.'}
          </p>
          <Button
            size="md"
            className="mt-6"
            loading={query.isFetching}
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={() => void query.refetch()}
          >
            Coba Lagi
          </Button>
        </div>
      </div>
    );
  }

  if (!query.data) return null;

  const { brandName, branchName, date, nowServing, waitingList, completedCount } = query.data;
  const visibleServing = nowServing.slice(0, 4);
  const extraServingCount = nowServing.length - visibleServing.length;
  const visibleWaiting = waitingList.slice(0, 6);
  const extraWaitingCount = waitingList.length - visibleWaiting.length;

  return (
    <div className="flex min-h-screen flex-col bg-brand-900 text-white lg:h-screen lg:overflow-hidden">
      <div className="barber-stripe h-1 w-full shrink-0" />

      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4 border-b border-white/10 px-6 py-4 xl:px-8 xl:py-5">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-black text-amber-400 shadow-lg ring-1 ring-amber-400/30 xl:h-14 xl:w-14">
            <Scissors className="h-6 w-6 xl:h-7 xl:w-7" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display truncate text-2xl font-bold tracking-tight xl:text-3xl">
              {brandName}
            </h1>
            <p className="truncate text-sm font-semibold text-amber-400 xl:text-base">
              {branchName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 xl:gap-6">
          {query.isError && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/15 px-3 py-1 text-xs font-semibold text-amber-300">
              <WifiOff className="h-3.5 w-3.5 animate-pulse" />
              Menyambung ulang...
            </span>
          )}

          <div className="hidden border-r border-white/10 pr-5 text-right sm:block">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-stone-400">
              Selesai Hari Ini
            </p>
            <p className="tabular-nums text-2xl font-extrabold text-amber-400 xl:text-3xl">
              {completedCount}
            </p>
          </div>

          <div className="text-right">
            <p className="tabular-nums text-2xl font-black leading-none tracking-tight text-white xl:text-3xl">
              {clockHm} <span className="text-xs font-semibold text-stone-400">WIB</span>
            </p>
            <p className="mt-1 text-xs text-stone-400">{formatDateLongId(date)}</p>
          </div>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? 'Keluar layar penuh' : 'Layar penuh'}
            title={isFullscreen ? 'Keluar layar penuh' : 'Mode layar penuh TV'}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-stone-300 transition hover:bg-white/10 hover:text-white"
          >
            {isFullscreen ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}
          </button>
        </div>
      </header>

      <main className="grid min-h-0 flex-1 gap-5 p-5 lg:grid-cols-12 xl:gap-7 xl:p-7">
        {/* Sedang Dilayani */}
        <section className="flex min-h-0 flex-col rounded-3xl border border-amber-400/30 bg-white/5 p-5 lg:col-span-6 xl:p-6">
          <div className="mb-4 flex shrink-0 items-center justify-between gap-2">
            <h2 className="text-base font-bold uppercase tracking-wider text-amber-400 xl:text-lg">
              Sedang Dilayani
            </h2>
            <span className="rounded-full bg-amber-400/15 px-3 py-0.5 text-xs font-bold text-amber-300">
              {nowServing.length} kursi aktif
            </span>
          </div>

          {visibleServing.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-white/10 px-6 py-10 text-center">
              <p className="text-lg font-medium text-stone-400 xl:text-xl">
                Kursi tersedia — silakan menuju kasir.
              </p>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col justify-start gap-3.5">
              {visibleServing.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-4 rounded-2xl bg-brand-600 px-5 py-4 shadow-lg xl:px-6 xl:py-5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold uppercase tracking-wider text-amber-200 xl:text-sm">
                      {item.barberName ?? 'Barber Bertugas'}
                    </p>
                    <p className="truncate text-xl font-extrabold text-white xl:text-2xl">
                      {item.customerName}
                    </p>
                    {item.serviceName && (
                      <p className="mt-0.5 truncate text-xs font-medium text-amber-100/90 xl:text-sm">
                        {item.serviceName}
                      </p>
                    )}
                  </div>
                  <span className="shrink-0 font-black tabular-nums text-4xl xl:text-5xl">
                    #{item.queueNumber}
                  </span>
                </div>
              ))}

              {extraServingCount > 0 && (
                <div className="shrink-0 text-center">
                  <span className="inline-flex items-center rounded-full border border-amber-400/30 bg-amber-400/15 px-3.5 py-1 text-xs font-bold text-amber-300">
                    +{extraServingCount} pelanggan sedang dilayani lainnya
                  </span>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Antrean Berikutnya */}
        <section className="flex min-h-0 flex-col rounded-3xl border border-white/10 bg-white/5 p-5 lg:col-span-6 xl:p-6">
          <div className="mb-4 flex shrink-0 items-center justify-between gap-2">
            <h2 className="text-base font-bold uppercase tracking-wider text-stone-200 xl:text-lg">
              Antrean Berikutnya ({waitingList.length})
            </h2>
            {extraWaitingCount > 0 && (
              <span className="inline-flex items-center rounded-full border border-amber-400/30 bg-amber-400/15 px-3 py-0.5 text-xs font-bold text-amber-300">
                +{extraWaitingCount} antrean lainnya
              </span>
            )}
          </div>

          {visibleWaiting.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-white/10 px-6 py-10 text-center">
              <p className="text-lg font-medium text-stone-400 xl:text-xl">
                Belum ada antrean menunggu.
              </p>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col justify-between gap-3">
              <div className="grid content-start gap-3 xl:grid-cols-2">
                {visibleWaiting.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3.5 xl:px-5 xl:py-4"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-lg font-bold text-white xl:text-xl">
                        {item.customerName}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-stone-400">
                        {item.source === 'online'
                          ? `Online Booking • ${item.slotTime}`
                          : 'Walk-In'}
                      </p>
                    </div>
                    <span className="shrink-0 font-black tabular-nums text-4xl text-amber-400 xl:text-5xl">
                      #{item.queueNumber}
                    </span>
                  </div>
                ))}
              </div>

              {extraWaitingCount > 0 && (
                <div className="shrink-0 pt-1 text-center">
                  <span className="inline-flex items-center rounded-full border border-white/15 bg-white/10 px-4 py-1.5 text-xs font-bold text-amber-300">
                    +{extraWaitingCount} antrean lainnya
                  </span>
                </div>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
