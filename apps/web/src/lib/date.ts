/**
 * Local-timezone date helpers.
 *
 * Never use `new Date().toISOString().slice(0, 10)` for "today": toISOString() is UTC,
 * so between 00:00–06:59 WIB it returns yesterday's date.
 */

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** `YYYY-MM-DD` for the given date in the browser's local timezone. */
export function toLocalIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Today as `YYYY-MM-DD` (local timezone). */
export function getLocalTodayIso(): string {
  return toLocalIsoDate(new Date());
}

/** First day of the current month as `YYYY-MM-DD` (local timezone). */
export function getLocalMonthStartIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
}

/** `YYYY-MM-DD` for N days before today (local timezone). */
export function getLocalDaysAgoIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return toLocalIsoDate(d);
}

/** First and last day of the previous month (local timezone). */
export function getLocalPrevMonthRange(): { from: string; to: string } {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const last = new Date(now.getFullYear(), now.getMonth(), 0);
  return { from: toLocalIsoDate(first), to: toLocalIsoDate(last) };
}

/** Current local time as `HH:MM`. */
export function getLocalTimeHm(): string {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "Jumat, 5 Desember 2026" */
export function formatDateLongId(value: Date | string = new Date()): string {
  const d = typeof value === 'string' ? parseDateLike(value) : value;
  return d.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/** "5 Des 2026" */
export function formatDateId(value: Date | string): string {
  const d = typeof value === 'string' ? parseDateLike(value) : value;
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "14:05" */
export function formatTimeId(value: Date | string): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

/** "5 Des 2026, 14:05" */
export function formatDateTimeId(value: Date | string): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return `${formatDateId(d)}, ${formatTimeId(d)}`;
}

/** Parses `YYYY-MM-DD` as a LOCAL date (not UTC midnight); other strings via Date constructor. */
function parseDateLike(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(value);
}
