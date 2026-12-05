import { buildWhatsAppUrl, formatRupiah } from '@barbersuite/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  MapPin,
  MessageCircle,
  RefreshCw,
  Scissors,
  Sparkles,
  User,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CopyButton } from '@/components/ui/CopyButton';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/StateViews';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { formatDateId, formatDateLongId, getLocalTimeHm, getLocalTodayIso } from '@/lib/date';

interface PublicBranchInfo {
  brandName: string;
  branch: {
    id: string;
    name: string;
    slug: string;
    address: string | null;
    phone: string | null;
    logoPath: string | null;
  };
  services: Array<{ id: string; name: string; price: number; durationMinutes: number | null }>;
  barbers: Array<{ id: string; name: string }>;
  takenSlots: Array<{ slotTime: string; barberId: string | null }>;
}

interface ConfirmedBooking {
  bookingCode: string;
  queueNumber: number;
  slotTime: string;
  bookingDate: string;
  serviceName: string;
  servicePrice: number;
  barberName: string;
  customerName: string;
}

const SLOTS = [
  '10:00',
  '11:00',
  '12:00',
  '13:00',
  '14:00',
  '15:00',
  '16:00',
  '17:00',
  '18:00',
  '19:00',
  '20:00',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'B';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function PublicBookingPage() {
  const { slug = '' } = useParams();
  const todayLocal = getLocalTodayIso();
  const [bookingDate, setBookingDate] = useState(() => getLocalTodayIso());
  const [serviceId, setServiceId] = useState('');
  const [barberId, setBarberId] = useState('');
  const [slotTime, setSlotTime] = useState('14:00');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<ConfirmedBooking | null>(null);

  const infoQuery = useQuery({
    queryKey: ['public-booking', slug, bookingDate],
    queryFn: () =>
      apiFetch<PublicBranchInfo>(`/api/v1/public/book/${slug}?date=${bookingDate}`, {
        skipAuth: true,
      }),
    enabled: Boolean(slug),
    retry: false,
  });

  useEffect(() => {
    if (!infoQuery.data) return;
    const { barbers: bList, takenSlots: taken } = infoQuery.data;
    const today = getLocalTodayIso();
    const nowHm = getLocalTimeHm();

    const isSlotBlocked = (sl: string) => {
      const isPast = bookingDate < today || (bookingDate === today && sl <= nowHm);
      if (isPast) return true;
      const slotBookings = taken.filter((t) => t.slotTime === sl);
      const takenBySelected = Boolean(
        barberId && slotBookings.some((t) => t.barberId === barberId),
      );
      const allBooked = !barberId && bList.length > 0 && slotBookings.length >= bList.length;
      return takenBySelected || allBooked;
    };

    if (!slotTime || isSlotBlocked(slotTime)) {
      const firstAvailable = SLOTS.find((sl) => !isSlotBlocked(sl)) ?? '';
      if (firstAvailable !== slotTime) {
        setSlotTime(firstAvailable);
      }
    }
  }, [bookingDate, barberId, infoQuery.data, slotTime]);

  const bookMutation = useMutation({
    mutationFn: () =>
      apiFetch<{
        booking: {
          bookingCode: string;
          queueNumber: number;
          slotTime: string;
          bookingDate: string;
        };
      }>(`/api/v1/public/book/${slug}`, {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          serviceId,
          barberId: barberId || null,
          bookingDate,
          slotTime,
        }),
      }),
    onSuccess: (res) => {
      const servicesList = infoQuery.data?.services ?? [];
      const barbersList = infoQuery.data?.barbers ?? [];
      const chosenService = servicesList.find((s) => s.id === serviceId);
      const chosenBarber = barbersList.find((b) => b.id === barberId);

      setErrorMsg(null);
      setConfirmed({
        ...res.booking,
        serviceName: chosenService?.name ?? 'Layanan Barbershop',
        servicePrice: chosenService?.price ?? 0,
        barberName: chosenBarber?.name ?? 'Siapa Saja',
        customerName: customerName.trim(),
      });
      void infoQuery.refetch();
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiRequestError ? err.message : 'Gagal membuat booking.');
    },
  });

  if (infoQuery.isLoading) {
    return (
      <div className="min-h-screen bg-canvas pb-12">
        <div className="bg-brand-900">
          <div className="barber-stripe h-1 w-full" />
          <div className="mx-auto max-w-lg space-y-3 px-4 pb-10 pt-7 text-center">
            <div className="mx-auto h-12 w-12 animate-pulse rounded-2xl bg-white/10" />
            <div className="mx-auto h-6 w-48 animate-pulse rounded-lg bg-white/10" />
            <div className="mx-auto h-4 w-36 animate-pulse rounded-lg bg-white/10" />
          </div>
        </div>
        <div className="mx-auto -mt-6 max-w-lg space-y-4 px-4">
          <Card className="space-y-4">
            <Skeleton className="h-4 w-32" />
            <div className="space-y-2">
              <Skeleton className="h-12 w-full rounded-xl" />
              <Skeleton className="h-12 w-full rounded-xl" />
              <Skeleton className="h-12 w-full rounded-xl" />
            </div>
            <Skeleton className="h-11 w-full rounded-xl" />
            <div className="grid grid-cols-4 gap-2">
              {Array.from({ length: 8 }).map((_, idx) => (
                <Skeleton key={idx} className="h-12 rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-12 w-full rounded-xl" />
          </Card>
        </div>
      </div>
    );
  }

  if (infoQuery.isError || !infoQuery.data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
        <Card className="max-w-md space-y-3 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-900 text-amber-400">
            <Scissors className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-brand-900">Halaman Booking Tidak Tersedia</h1>
            <p className="mt-1 text-xs text-muted">
              {infoQuery.error instanceof ApiRequestError
                ? infoQuery.error.message
                : 'Pastikan tautan cabang benar atau fitur Online Booking aktif pada paket barbershop ini.'}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            loading={infoQuery.isFetching}
            onClick={() => void infoQuery.refetch()}
          >
            Muat Ulang
          </Button>
        </Card>
      </div>
    );
  }

  const { brandName, branch, services, barbers, takenSlots } = infoQuery.data;
  const nowHm = getLocalTimeHm();

  function getSlotMeta(sl: string) {
    const isPast = bookingDate < todayLocal || (bookingDate === todayLocal && sl <= nowHm);
    const slotBookings = takenSlots.filter((t) => t.slotTime === sl);
    const takenBySelectedBarber = Boolean(
      barberId && slotBookings.some((t) => t.barberId === barberId),
    );
    const allBarbersBooked =
      !barberId && barbers.length > 0 && slotBookings.length >= barbers.length;
    const isBookedOut = takenBySelectedBarber || allBarbersBooked;
    const isUnavailable = isBookedOut || isPast;
    return {
      count: slotBookings.length,
      isPast,
      isBookedOut,
      isUnavailable,
    };
  }

  const selectedService = services.find((s) => s.id === serviceId);
  const selectedBarber = barbers.find((b) => b.id === barberId);
  const selectedSlotMeta = slotTime ? getSlotMeta(slotTime) : null;
  const selectedSlotUnavailable = !slotTime || Boolean(selectedSlotMeta?.isUnavailable);
  const hasAnySlotAvailable = SLOTS.some((sl) => !getSlotMeta(sl).isUnavailable);

  const isNameValid = customerName.trim().length >= 2;
  const isPhoneValid = customerPhone.trim().length >= 9;
  const canSubmit = Boolean(serviceId && !selectedSlotUnavailable && isNameValid && isPhoneValid);

  let incompleteHint: string | null = null;
  if (services.length > 0 && !canSubmit) {
    if (!serviceId) {
      incompleteHint = 'Pilih layanan pada langkah 1 untuk melanjutkan booking.';
    } else if (selectedSlotUnavailable) {
      incompleteHint = 'Pilih tanggal atau jam kedatangan yang masih tersedia.';
    } else if (!isNameValid || !isPhoneValid) {
      incompleteHint = 'Lengkapi nama lengkap dan nomor WhatsApp aktif Anda.';
    }
  }

  let waUrl: string | null = null;
  if (confirmed && branch.phone) {
    try {
      const waMessage = [
        `Halo ${brandName} (${branch.name}),`,
        'Saya sudah melakukan booking online:',
        '',
        `• Kode Booking: ${confirmed.bookingCode} (Antrean #${confirmed.queueNumber})`,
        `• Nama: ${confirmed.customerName}`,
        `• Layanan: ${confirmed.serviceName} (${formatRupiah(confirmed.servicePrice)})`,
        `• Barber: ${confirmed.barberName}`,
        `• Jadwal: ${formatDateLongId(confirmed.bookingDate)} pukul ${confirmed.slotTime}`,
        '',
        'Mohon dicatat ya, terima kasih!',
      ].join('\n');
      waUrl = buildWhatsAppUrl(branch.phone, waMessage);
    } catch {
      waUrl = null;
    }
  }

  return (
    <div className="min-h-screen bg-canvas pb-12">
      <header className="bg-brand-900 text-white">
        <div className="barber-stripe h-1 w-full" />
        <div className="mx-auto max-w-lg space-y-1.5 px-4 pb-10 pt-7 text-center">
          {branch.logoPath ? (
            <img
              src={branch.logoPath}
              alt={brandName}
              className="mx-auto h-14 w-14 rounded-2xl border border-white/15 bg-white object-contain p-1.5 shadow-lg"
            />
          ) : (
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-black text-amber-400 ring-1 ring-amber-400/30">
              <Scissors className="h-6 w-6" />
            </div>
          )}
          <h1 className="font-display text-2xl font-bold">{brandName}</h1>
          <p className="text-sm font-semibold text-amber-400">{branch.name}</p>
          {branch.address && (
            <p className="inline-flex items-center gap-1 text-xs text-stone-400">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-amber-400" /> {branch.address}
            </p>
          )}
        </div>
      </header>

      <div className="mx-auto -mt-6 max-w-lg space-y-5 px-4">
        {confirmed ? (
          <Card className="space-y-4 border-green-200 bg-white shadow-card">
            <div className="text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-success" />
              <div className="mt-2">
                <Badge tone="success">BOOKING TERKONFIRMASI</Badge>
              </div>
              <h2 className="mt-2.5 font-mono text-3xl font-extrabold tracking-wide text-brand-900">
                {confirmed.bookingCode}
              </h2>
              <p className="text-sm font-bold text-brand-700">
                Nomor Antrean #{confirmed.queueNumber}
              </p>
            </div>

            {/* Rich Booking Details */}
            <div className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-stone-50/80 px-4 py-1 text-xs">
              <div className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-muted">Layanan</span>
                <span className="text-right font-bold text-brand-900">
                  {confirmed.serviceName} ·{' '}
                  <span className="tabular-nums text-brand-700">
                    {formatRupiah(confirmed.servicePrice)}
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-muted">Barber</span>
                <span className="font-semibold text-ink">{confirmed.barberName}</span>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-muted">Tanggal & Jam</span>
                <span className="text-right font-semibold text-ink">
                  {formatDateLongId(confirmed.bookingDate)} · {confirmed.slotTime}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3 py-2.5">
                <span className="shrink-0 text-muted">Lokasi Cabang</span>
                <div className="text-right">
                  <p className="font-bold text-brand-900">{branch.name}</p>
                  {branch.address && <p className="mt-0.5 text-[11px] text-muted">{branch.address}</p>}
                </div>
              </div>
            </div>

            {/* Screenshot Reminder */}
            <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <Camera className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                Simpan <strong>screenshot</strong> layar ini atau salin kode booking untuk
                ditunjukkan ke kasir saat tiba.
              </span>
            </div>

            <div className="grid gap-2">
              <CopyButton
                text={confirmed.bookingCode}
                label="Salin Kode Booking"
                variant="solid"
                successMessage="Kode booking berhasil disalin."
                className="w-full"
              />
              {waUrl && (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-success px-4 text-sm font-semibold text-white transition hover:bg-green-700 active:scale-[0.98]"
                >
                  <MessageCircle className="h-4 w-4" />
                  Simpan / Konfirmasi via WhatsApp Cabang
                </a>
              )}
              <Button variant="outline" fullWidth onClick={() => setConfirmed(null)}>
                Buat Booking Lain
              </Button>
            </div>
          </Card>
        ) : services.length === 0 ? (
          <EmptyState
            icon={<Scissors className="h-6 w-6" />}
            title="Belum Ada Layanan Aktif"
            description="Cabang ini belum menampilkan layanan untuk booking online. Silakan datang langsung (walk-in) ke cabang."
          />
        ) : (
          <Card className="space-y-5 shadow-card">
            {/* 1. Pilih Layanan */}
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-muted">
                1. Pilih Layanan *
              </label>
              <div className="grid gap-2">
                {services.map((s) => {
                  const active = serviceId === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setServiceId(s.id)}
                      className={`flex min-h-[48px] items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left text-xs transition active:scale-[0.99] ${
                        active
                          ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600'
                          : 'border-stone-200 bg-white hover:bg-stone-50'
                      }`}
                    >
                      <span className="font-bold text-brand-900">
                        {s.name}
                        {s.durationMinutes ? (
                          <span className="font-medium text-muted">
                            {' '}
                            · {s.durationMinutes} mnt
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 font-bold tabular-nums text-brand-700">
                        {formatRupiah(s.price)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Tanggal */}
            <div className="space-y-2">
              <label
                htmlFor="booking-date-input"
                className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted"
              >
                <Calendar className="h-3.5 w-3.5 text-brand-600" /> 2. Pilih Tanggal
              </label>
              <input
                id="booking-date-input"
                type="date"
                min={todayLocal}
                value={bookingDate}
                onChange={(e) => {
                  if (e.target.value) setBookingDate(e.target.value);
                }}
                className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3.5 text-sm font-semibold text-ink focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/30"
              />
            </div>

            {/* 3. Barber Avatar Chips */}
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-muted">
                3. Pilih Barber (Opsional)
              </label>
              <div
                role="radiogroup"
                aria-label="Pilih Barber"
                className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 py-0.5"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={barberId === ''}
                  onClick={() => setBarberId('')}
                  className={`inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                    barberId === ''
                      ? 'border-brand-900 bg-brand-900 text-white'
                      : 'border-stone-200 bg-white text-ink hover:border-stone-300'
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full ${
                      barberId === ''
                        ? 'bg-amber-400 text-brand-950'
                        : 'bg-stone-100 text-brand-700'
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                  <span>Siapa Saja</span>
                </button>

                {barbers.map((b) => {
                  const active = barberId === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setBarberId(b.id)}
                      className={`inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                        active
                          ? 'border-brand-900 bg-brand-900 text-white'
                          : 'border-stone-200 bg-white text-ink hover:border-stone-300'
                      }`}
                    >
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-extrabold ${
                          active ? 'bg-amber-400 text-brand-950' : 'bg-stone-100 text-brand-900'
                        }`}
                      >
                        {getInitials(b.name)}
                      </span>
                      <span>{b.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. Pilih Jam Kedatangan */}
            <div className="space-y-2">
              <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted">
                <Clock className="h-3.5 w-3.5 text-brand-600" /> 4. Pilih Jam Kedatangan
              </label>
              <div className="grid grid-cols-4 gap-2">
                {SLOTS.map((sl) => {
                  const meta = getSlotMeta(sl);
                  const isSelected = slotTime === sl && !meta.isUnavailable;
                  return (
                    <button
                      key={sl}
                      type="button"
                      disabled={meta.isUnavailable}
                      onClick={() => setSlotTime(sl)}
                      className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-1 py-2 text-xs font-bold transition ${
                        meta.isUnavailable
                          ? 'cursor-not-allowed border-stone-200 bg-stone-100 text-stone-400'
                          : isSelected
                            ? 'border-brand-900 bg-brand-900 text-white shadow-sm'
                            : 'border-stone-200 bg-white text-ink hover:bg-stone-50'
                      }`}
                    >
                      <span className={meta.isUnavailable ? 'line-through' : ''}>{sl}</span>
                      {meta.isPast ? (
                        <span className="text-[10px] font-semibold">Lewat</span>
                      ) : meta.isBookedOut ? (
                        <span className="text-[10px] font-semibold">Penuh</span>
                      ) : meta.count > 0 ? (
                        <span
                          className={`text-[10px] font-medium ${
                            isSelected ? 'text-amber-300' : 'text-amber-700'
                          }`}
                        >
                          {meta.count} antre
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              {!hasAnySlotAvailable ? (
                <p className="text-[11px] font-semibold text-amber-700">
                  Semua jam pada tanggal ini sudah lewat atau penuh. Silakan pilih tanggal besok
                  atau ganti pilihan barber.
                </p>
              ) : selectedSlotUnavailable ? (
                <p className="text-[11px] font-semibold text-amber-700">
                  Slot jam ini tidak tersedia. Silakan ketuk salah satu jam yang aktif di atas.
                </p>
              ) : null}
            </div>

            {/* 5. Data Anda */}
            <div className="space-y-2.5">
              <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted">
                <User className="h-3.5 w-3.5 text-brand-600" /> 5. Data Anda
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Nama Anda *"
                  autoComplete="name"
                  placeholder="Nama lengkap"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                />
                <Input
                  label="No. WhatsApp *"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="081234567890"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                />
              </div>
            </div>

            {/* Compact Booking Summary Strip */}
            <div className="rounded-2xl border border-stone-200 bg-stone-50 p-3.5 text-xs">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted">
                Ringkasan Booking
              </p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                <div>
                  <span className="text-muted">Layanan: </span>
                  <strong className="text-brand-900">
                    {selectedService ? selectedService.name : 'Belum dipilih'}
                  </strong>
                </div>
                <div>
                  <span className="text-muted">Barber: </span>
                  <strong className="text-brand-900">
                    {selectedBarber ? selectedBarber.name : 'Siapa Saja'}
                  </strong>
                </div>
                <div>
                  <span className="text-muted">Jadwal: </span>
                  <strong className="text-brand-900">
                    {formatDateId(bookingDate)}
                    {slotTime && !selectedSlotUnavailable ? `, ${slotTime}` : ''}
                  </strong>
                </div>
                <div>
                  <span className="text-muted">Estimasi Harga: </span>
                  <strong className="tabular-nums text-brand-700">
                    {selectedService ? formatRupiah(selectedService.price) : '-'}
                  </strong>
                </div>
              </div>
            </div>

            {errorMsg && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-semibold text-danger"
              >
                {errorMsg}
              </p>
            )}

            <div className="space-y-2">
              <Button
                fullWidth
                size="lg"
                disabled={!canSubmit}
                loading={bookMutation.isPending}
                onClick={() => bookMutation.mutate()}
              >
                Konfirmasi Booking Sekarang
              </Button>
              {incompleteHint && (
                <p className="text-center text-[11px] text-muted">{incompleteHint}</p>
              )}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
