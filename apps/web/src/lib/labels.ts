import type { BaseRole } from '@barbersuite/shared';

export type LabelTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

export interface LabelDef {
  label: string;
  tone: LabelTone;
}

function lookup(map: Record<string, LabelDef>, key: string | null | undefined): LabelDef {
  if (!key) return { label: '-', tone: 'neutral' };
  return map[key] ?? { label: humanize(key), tone: 'neutral' };
}

/** `branch_manager` → `Branch Manager`, `transaction.void` → `Transaction Void` */
export function humanize(raw: string): string {
  return raw
    .replace(/[._-]+/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export const ROLE_LABELS: Record<BaseRole | 'superadmin', string> = {
  owner: 'Pemilik',
  branch_manager: 'Kepala Cabang',
  cashier: 'Kasir',
  barber: 'Barber',
  superadmin: 'Super Admin',
};

export function roleLabel(role: string | null | undefined): string {
  if (!role) return '-';
  return ROLE_LABELS[role as BaseRole] ?? humanize(role);
}

const QUEUE_STATUS: Record<string, LabelDef> = {
  booked: { label: 'Booking', tone: 'brand' },
  waiting: { label: 'Menunggu', tone: 'brand' },
  checked_in: { label: 'Sudah Datang', tone: 'warning' },
  in_service: { label: 'Dilayani', tone: 'success' },
  done: { label: 'Selesai', tone: 'neutral' },
  completed: { label: 'Selesai', tone: 'neutral' },
  cancelled: { label: 'Dibatalkan', tone: 'danger' },
  no_show: { label: 'Tidak Datang', tone: 'danger' },
};
export const queueStatus = (s: string | null | undefined) => lookup(QUEUE_STATUS, s);

const SHIFT_STATUS: Record<string, LabelDef> = {
  open: { label: 'Aktif', tone: 'success' },
  closed: { label: 'Ditutup', tone: 'neutral' },
};
export const shiftStatus = (s: string | null | undefined) => lookup(SHIFT_STATUS, s);

const TRX_STATUS: Record<string, LabelDef> = {
  completed: { label: 'Selesai', tone: 'success' },
  void: { label: 'Void', tone: 'danger' },
  pending_void: { label: 'Menunggu Void', tone: 'warning' },
};
export const trxStatus = (s: string | null | undefined) => lookup(TRX_STATUS, s);

const PAYMENT_METHOD: Record<string, LabelDef> = {
  cash: { label: 'Tunai', tone: 'neutral' },
  qris: { label: 'QRIS', tone: 'brand' },
  transfer: { label: 'Transfer', tone: 'brand' },
  split: { label: 'Split', tone: 'warning' },
  package_redeem: { label: 'Paket', tone: 'success' },
};
export const paymentMethodLabel = (s: string | null | undefined) => lookup(PAYMENT_METHOD, s);

const APPROVAL_TYPE: Record<string, LabelDef> = {
  void_trx: { label: 'Void Transaksi', tone: 'danger' },
  void_transaction: { label: 'Void Transaksi', tone: 'danger' },
  high_discount: { label: 'Diskon Besar', tone: 'warning' },
  kasbon: { label: 'Kasbon', tone: 'brand' },
  cash_variance: { label: 'Selisih Kas', tone: 'warning' },
};
export const approvalType = (s: string | null | undefined) => lookup(APPROVAL_TYPE, s);

const APPROVAL_STATUS: Record<string, LabelDef> = {
  pending: { label: 'Menunggu', tone: 'warning' },
  approved: { label: 'Disetujui', tone: 'success' },
  rejected: { label: 'Ditolak', tone: 'danger' },
};
export const approvalStatus = (s: string | null | undefined) => lookup(APPROVAL_STATUS, s);

const INVOICE_STATUS: Record<string, LabelDef> = {
  pending: { label: 'Menunggu Pembayaran', tone: 'warning' },
  awaiting_payment: { label: 'Menunggu Pembayaran', tone: 'warning' },
  paid: { label: 'Lunas', tone: 'success' },
  rejected: { label: 'Ditolak', tone: 'danger' },
  expired: { label: 'Kedaluwarsa', tone: 'neutral' },
  cancelled: { label: 'Dibatalkan', tone: 'neutral' },
};
export const invoiceStatus = (s: string | null | undefined) => lookup(INVOICE_STATUS, s);

const SUBSCRIPTION_STATUS: Record<string, LabelDef> = {
  trial: { label: 'Free Trial', tone: 'brand' },
  active: { label: 'Aktif', tone: 'success' },
  grace_period: { label: 'Masa Tenggang', tone: 'warning' },
  suspended: { label: 'Suspended', tone: 'danger' },
  cancelled: { label: 'Dibatalkan', tone: 'neutral' },
};
export const subscriptionStatus = (s: string | null | undefined) => lookup(SUBSCRIPTION_STATUS, s);

const ATTENDANCE_STATUS: Record<string, LabelDef> = {
  present: { label: 'Dalam Radius', tone: 'success' },
  on_time: { label: 'Tepat Waktu', tone: 'success' },
  late: { label: 'Terlambat', tone: 'warning' },
  out_of_range: { label: 'Luar Radius', tone: 'warning' },
};
export const attendanceStatus = (s: string | null | undefined) => lookup(ATTENDANCE_STATUS, s);

const AUDIT_ACTION: Record<string, string> = {
  tenant_register: 'Pendaftaran Barbershop',
  'transaction.create': 'Transaksi Baru',
  'transaction.void': 'Void Transaksi',
  transaction_void: 'Void Transaksi',
  'shift.open': 'Buka Shift',
  'shift.close': 'Tutup Shift',
  shift_open: 'Buka Shift',
  shift_close: 'Tutup Shift',
  'expense.create': 'Catat Pengeluaran',
  'expense.delete': 'Hapus Pengeluaran',
  'stock.opname': 'Stok Opname',
  'stock.restock': 'Restock Produk',
  'user.reset_password': 'Reset Password',
  'user.create': 'Tambah Staf',
  'payroll.settle': 'Tutup Slip Gaji',
  'service.price_override': 'Ubah Harga Cabang',
};
export function auditActionLabel(action: string): string {
  return AUDIT_ACTION[action] ?? humanize(action);
}
