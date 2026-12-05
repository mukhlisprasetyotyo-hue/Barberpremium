import type { ReactNode } from 'react';
import {
  Building2,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Settings,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { NavLink, Navigate, useNavigate } from 'react-router-dom';
import { confirmDialog } from '@/stores/dialogStore';
import { clearSuperAdminToken, getSuperAdminToken } from './superAdminApi';

const SA_NAV = [
  {
    to: '/superadmin/dashboard',
    label: 'Dashboard SaaS',
    shortLabel: 'Dashboard',
    icon: LayoutDashboard,
  },
  {
    to: '/superadmin/invoices',
    label: 'Verifikasi Invoice',
    shortLabel: 'Invoices',
    icon: CreditCard,
  },
  {
    to: '/superadmin/tenants',
    label: 'Daftar Tenant',
    shortLabel: 'Tenants',
    icon: Building2,
  },
  {
    to: '/superadmin/plans',
    label: 'Paket & Fitur',
    shortLabel: 'Paket',
    icon: Sliders,
  },
  {
    to: '/superadmin/settings',
    label: 'Pengaturan Billing',
    shortLabel: 'Settings',
    icon: Settings,
  },
];

export function SuperAdminLayout({ children }: { children: ReactNode }) {
  const navigate = useNavigate();

  if (!getSuperAdminToken()) {
    return <Navigate to="/superadmin/login" replace />;
  }

  async function handleLogout() {
    const ok = await confirmDialog({
      title: 'Keluar dari Panel Super Admin?',
      message: 'Sesi Super Admin pada perangkat ini akan diakhiri.',
      confirmLabel: 'Ya, Keluar',
      tone: 'warning',
    });
    if (!ok) return;
    clearSuperAdminToken();
    navigate('/superadmin/login', { replace: true });
  }

  return (
    <div className="min-h-screen bg-canvas text-ink lg:flex">
      {/* Desktop Sidebar (>= 1024px) */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-64 lg:flex-col lg:bg-brand-900 lg:text-white">
        <div className="barber-stripe h-1 w-full shrink-0" />
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black text-amber-400 ring-1 ring-amber-400/30">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="font-display truncate text-base font-bold text-white">Super Admin</p>
            <p className="truncate text-[10px] uppercase tracking-[0.14em] text-amber-400">
              BarberSuite SaaS
            </p>
          </div>
        </div>

        <nav aria-label="Menu Super Admin" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {SA_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex min-h-[42px] items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-white/10 text-amber-400'
                      : 'text-stone-300 hover:bg-white/5 hover:text-white'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4">
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-white/10 px-3 text-xs font-semibold text-stone-200 transition hover:bg-white/15"
          >
            <LogOut className="h-3.5 w-3.5 text-amber-400" />
            <span>Keluar Super Admin</span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col lg:pl-64">
        {/* Compact Sticky Mobile Top Bar (< 1024px) */}
        <header className="pt-safe sticky top-0 z-30 bg-brand-900 text-white shadow-sm lg:hidden">
          <div className="barber-stripe h-1 w-full" />
          <div className="flex h-14 items-center justify-between px-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black text-amber-400 ring-1 ring-amber-400/30">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="font-display truncate text-sm font-bold leading-tight text-white">
                  Super Admin SaaS
                </p>
                <p className="truncate text-[10px] uppercase tracking-wider text-amber-400">
                  BarberSuite Control
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Keluar Super Admin"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-stone-300 transition hover:bg-white/10 hover:text-white active:scale-95"
            >
              <LogOut className="h-5 w-5 text-amber-400" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 pb-24 lg:px-8 lg:py-7 lg:pb-8">
          {children}
        </main>
      </div>

      {/* Fixed 5-Tab Mobile Bottom Navigation Bar (< 1024px) */}
      <nav
        aria-label="Navigasi Super Admin"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-brand-900 shadow-[0_-4px_16px_rgba(0,0,0,0.16)] lg:hidden"
      >
        <div className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center px-1">
          {SA_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition ${
                    isActive ? 'text-amber-400' : 'text-stone-400 hover:text-stone-200'
                  }`
                }
              >
                <Icon className="h-5 w-5" />
                <span>{item.shortLabel}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
