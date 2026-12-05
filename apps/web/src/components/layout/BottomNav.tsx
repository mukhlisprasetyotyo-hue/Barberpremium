import type { BaseRole } from '@barbersuite/shared';
import {
  BarChart3,
  CalendarClock,
  Home,
  LogOut,
  Menu,
  Plus,
  Receipt,
  UserCheck,
  Users,
} from 'lucide-react';
import { NavLink, useLocation } from 'react-router-dom';

const MORE_ROUTES = [
  '/more',
  '/queue',
  '/transactions',
  '/shifts',
  '/expenses',
  '/payroll',
  '/inventory',
  '/packages',
  '/attendance',
  '/approvals',
  '/branches',
  '/users',
  '/services',
  '/barbers',
  '/audit',
  '/enterprise',
  '/billing',
];

const itemClass = (active: boolean) =>
  `relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition ${
    active ? 'text-amber-400' : 'text-stone-400 hover:text-stone-200'
  }`;

export function BottomNav({
  role,
  unreadNotif = 0,
  onLogout,
}: {
  role: BaseRole;
  unreadNotif?: number;
  onLogout: () => void;
}) {
  const { pathname } = useLocation();

  if (role === 'barber') {
    return (
      <nav
        aria-label="Navigasi barber"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-brand-900 shadow-[0_-4px_16px_rgba(0,0,0,0.12)] lg:hidden print:hidden"
      >
        <div className="mx-auto grid h-16 max-w-md grid-cols-2 items-center px-4">
          <NavLink
            to="/barber"
            className={({ isActive }) => itemClass(isActive || pathname === '/')}
          >
            <UserCheck className="h-5 w-5" />
            <span>Portal Barber</span>
          </NavLink>
          <button type="button" onClick={onLogout} className={itemClass(false)}>
            <LogOut className="h-5 w-5" />
            <span>Keluar</span>
          </button>
        </div>
      </nav>
    );
  }

  if (role === 'cashier') {
    const isCashierMore = ['/more', '/shifts', '/expenses', '/customers', '/packages', '/approvals'].some(
      (r) => pathname.startsWith(r),
    );
    return (
      <nav
        aria-label="Navigasi kasir"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-brand-900 shadow-[0_-4px_16px_rgba(0,0,0,0.12)] lg:hidden print:hidden"
      >
        <div className="mx-auto grid h-16 max-w-md grid-cols-4 items-center px-2">
          <NavLink to="/pos" className={({ isActive }) => itemClass(isActive)}>
            <Plus className="h-5 w-5 stroke-[2.5]" />
            <span>Kasir</span>
          </NavLink>

          <NavLink to="/queue" className={({ isActive }) => itemClass(isActive)}>
            <CalendarClock className="h-5 w-5" />
            <span>Antrean</span>
          </NavLink>

          <NavLink to="/transactions" className={({ isActive }) => itemClass(isActive)}>
            <Receipt className="h-5 w-5" />
            <span>Riwayat</span>
          </NavLink>

          <NavLink
            to="/more"
            aria-label={
              unreadNotif > 0 ? `Lainnya (${unreadNotif} notifikasi belum dibaca)` : 'Lainnya'
            }
            className={() => itemClass(isCashierMore)}
          >
            <span className="relative">
              <Menu className="h-5 w-5" />
              {unreadNotif > 0 && (
                <span className="absolute -right-2 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-danger px-1 text-[9px] font-bold text-white">
                  {unreadNotif > 9 ? '9+' : unreadNotif}
                </span>
              )}
            </span>
            <span>Lainnya</span>
          </NavLink>
        </div>
      </nav>
    );
  }

  // Owner — 5-tab monitoring & management bottom nav (no Kasir POS button)
  if (role === 'owner') {
    const isOwnerMoreActive = MORE_ROUTES.filter((r) => r !== '/queue').some((r) =>
      pathname.startsWith(r),
    );
    return (
      <nav
        aria-label="Navigasi owner"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-brand-900 shadow-[0_-4px_16px_rgba(0,0,0,0.16)] lg:hidden print:hidden"
      >
        <div className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center px-1">
          <NavLink to="/" end className={({ isActive }) => itemClass(isActive)}>
            <Home className="h-5 w-5" />
            <span>Beranda</span>
          </NavLink>

          <NavLink to="/queue" className={({ isActive }) => itemClass(isActive)}>
            <CalendarClock className="h-5 w-5" />
            <span>Antrean</span>
          </NavLink>

          <NavLink to="/customers" className={({ isActive }) => itemClass(isActive)}>
            <Users className="h-5 w-5" />
            <span>Pelanggan</span>
          </NavLink>

          <NavLink to="/reports" className={({ isActive }) => itemClass(isActive)}>
            <BarChart3 className="h-5 w-5" />
            <span>Laporan</span>
          </NavLink>

          <NavLink
            to="/more"
            aria-label={
              unreadNotif > 0 ? `Lainnya (${unreadNotif} notifikasi belum dibaca)` : 'Lainnya'
            }
            className={() => itemClass(isOwnerMoreActive)}
          >
            <span className="relative">
              <Menu className="h-5 w-5" />
              {unreadNotif > 0 && (
                <span className="absolute -right-2 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-danger px-1 text-[9px] font-bold text-white">
                  {unreadNotif > 9 ? '9+' : unreadNotif}
                </span>
              )}
            </span>
            <span>Lainnya</span>
          </NavLink>
        </div>
      </nav>
    );
  }

  // Branch Manager — 5-tab barbershop bottom nav with floating center Kasir button
  const isMoreActive = MORE_ROUTES.some((r) => pathname.startsWith(r));

  return (
    <nav
      aria-label="Navigasi utama"
      className="pb-safe fixed inset-x-0 bottom-0 z-40 bg-brand-900 shadow-[0_-4px_16px_rgba(0,0,0,0.16)] lg:hidden print:hidden"
    >
      <div className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center px-1">
        <NavLink to="/" end className={({ isActive }) => itemClass(isActive)}>
          <Home className="h-5 w-5" />
          <span>Beranda</span>
        </NavLink>

        <NavLink to="/customers" className={({ isActive }) => itemClass(isActive)}>
          <Users className="h-5 w-5" />
          <span>Pelanggan</span>
        </NavLink>

        <NavLink
          to="/pos"
          aria-label="Kasir Transaksi Baru"
          className="flex flex-col items-center justify-center"
        >
          <span className="-mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-lg shadow-black/30 ring-4 ring-brand-900 transition active:scale-95">
            <Plus className="h-6 w-6 stroke-[2.5]" />
          </span>
          <span className="mt-0.5 text-[11px] font-semibold text-amber-400">Kasir</span>
        </NavLink>

        <NavLink to="/reports" className={({ isActive }) => itemClass(isActive)}>
          <BarChart3 className="h-5 w-5" />
          <span>Laporan</span>
        </NavLink>

        <NavLink
          to="/more"
          aria-label={
            unreadNotif > 0 ? `Lainnya (${unreadNotif} notifikasi belum dibaca)` : 'Lainnya'
          }
          className={() => itemClass(isMoreActive)}
        >
          <span className="relative">
            <Menu className="h-5 w-5" />
            {unreadNotif > 0 && (
              <span className="absolute -right-2 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-danger px-1 text-[9px] font-bold text-white">
                {unreadNotif > 9 ? '9+' : unreadNotif}
              </span>
            )}
          </span>
          <span>Lainnya</span>
        </NavLink>
      </div>
    </nav>
  );
}
