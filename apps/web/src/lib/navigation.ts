import type { BaseRole } from '@barbersuite/shared';

export const OPS_ROLES: BaseRole[] = ['owner', 'branch_manager', 'cashier'];
export const MGMT_ROLES: BaseRole[] = ['owner', 'branch_manager'];
export const OWNER_ONLY: BaseRole[] = ['owner'];
export const BARBER_ONLY: BaseRole[] = ['barber'];

export interface PageMeta {
  title: string;
  /** Mobile back target; omitted for pages that are bottom-nav tabs for this role. */
  backTo?: string;
}

const TITLES: Record<string, string> = {
  '/queue': 'Antrean & Booking',
  '/transactions': 'Riwayat Transaksi',
  '/shifts': 'Shift Kasir',
  '/expenses': 'Pengeluaran',
  '/reports': 'Laporan',
  '/payroll': 'Komisi & Payroll',
  '/inventory': 'Inventaris Stok',
  '/packages': 'Paket & Member',
  '/attendance': 'Absensi GPS',
  '/approvals': 'Persetujuan & Alert',
  '/branches': 'Cabang & Branding',
  '/users': 'Tim & Akses',
  '/services': 'Layanan & Harga',
  '/barbers': 'Tim Barber',
  '/customers': 'Pelanggan',
  '/audit': 'Log Aktivitas',
  '/enterprise': 'Enterprise Hub',
  '/billing': 'Langganan & Tagihan',
};

/** Paths that are top-level bottom-nav tabs (no back arrow) per role. */
const TAB_PATHS: Record<BaseRole, string[]> = {
  owner: ['/', '/queue', '/customers', '/reports', '/more'],
  branch_manager: ['/', '/customers', '/pos', '/reports', '/more'],
  cashier: ['/pos', '/queue', '/transactions', '/more'],
  barber: ['/', '/barber'],
};

export function getPageMeta(pathname: string, role: BaseRole): PageMeta | null {
  const title = TITLES[pathname];
  if (!title) return null;
  const isTab = TAB_PATHS[role]?.includes(pathname);
  return isTab ? { title } : { title, backTo: '/more' };
}
