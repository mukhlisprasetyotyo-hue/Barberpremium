import type { BaseRole } from '@barbersuite/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  Clock,
  CreditCard,
  Crown,
  Gift,
  Home,
  Lock,
  LogOut,
  MapPin,
  Package,
  Plus,
  Receipt,
  ReceiptText,
  Scissors,
  Shield,
  ShieldAlert,
  Store,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { type CSSProperties, type ReactNode, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { BottomNav } from '@/components/layout/BottomNav';
import { PageHeader } from '@/components/layout/PageHeader';
import { apiFetch } from '@/lib/apiClient';
import { getPageMeta, MGMT_ROLES, OPS_ROLES, OWNER_ONLY } from '@/lib/navigation';
import { useLogout } from '@/lib/useLogout';
import { type MeResponse, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';

interface AppShellProps {
  me: MeResponse;
  children: ReactNode;
}

const DESKTOP_NAV: Array<{
  to: string;
  label: string;
  icon: typeof Home;
  roles: BaseRole[];
  end?: boolean;
}> = [
  { to: '/', label: 'Beranda', icon: Home, roles: MGMT_ROLES, end: true },
  { to: '/barber', label: 'Portal Barber', icon: UserCheck, roles: ['barber'] },
  { to: '/pos', label: 'Kasir', icon: Plus, roles: ['cashier'] },
  { to: '/queue', label: 'Antrean & Booking', icon: CalendarClock, roles: OPS_ROLES },
  { to: '/transactions', label: 'Transaksi', icon: Receipt, roles: OPS_ROLES },
  { to: '/shifts', label: 'Shift Kasir', icon: Clock, roles: OPS_ROLES },
  { to: '/customers', label: 'Pelanggan', icon: Users, roles: OPS_ROLES },
  { to: '/expenses', label: 'Pengeluaran', icon: ReceiptText, roles: OPS_ROLES },
  { to: '/reports', label: 'Laporan', icon: BarChart3, roles: MGMT_ROLES },
  { to: '/payroll', label: 'Komisi & Payroll', icon: Wallet, roles: MGMT_ROLES },
  { to: '/inventory', label: 'Inventaris Stok', icon: Package, roles: MGMT_ROLES },
  { to: '/packages', label: 'Paket & Member', icon: Gift, roles: OPS_ROLES },
  { to: '/attendance', label: 'Absensi GPS', icon: MapPin, roles: MGMT_ROLES },
  { to: '/approvals', label: 'Persetujuan', icon: Bell, roles: OPS_ROLES },
  { to: '/services', label: 'Layanan', icon: Scissors, roles: MGMT_ROLES },
  { to: '/barbers', label: 'Barber', icon: UserCheck, roles: MGMT_ROLES },
  { to: '/branches', label: 'Cabang & Branding', icon: Store, roles: MGMT_ROLES },
  { to: '/users', label: 'Tim & Akses', icon: Users, roles: MGMT_ROLES },
  { to: '/audit', label: 'Log Aktivitas', icon: Shield, roles: MGMT_ROLES },
  { to: '/enterprise', label: 'Enterprise Hub', icon: Crown, roles: OWNER_ONLY },
  { to: '/billing', label: 'Langganan', icon: CreditCard, roles: OWNER_ONLY },
];

const FULL_BLEED_PATHS = ['/', '/barber', '/pos', '/more'];

export function AppShell({ me, children }: AppShellProps) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useAuthStore((s) => s.session);
  const setActiveBranchId = useAuthStore((s) => s.setActiveBranchId);
  const clearSession = useAuthStore((s) => s.clearSession);
  const showToast = useUiStore((s) => s.showToast);
  const logout = useLogout();
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const activeBranchId = session?.activeBranchId ?? me.branches[0]?.id ?? '';
  const activeBranch = me.branches.find((b) => b.id === activeBranchId) ?? me.branches[0];

  const notifQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<{ unreadCount: number }>('/api/v1/notifications'),
    refetchInterval: 30_000,
    enabled: me.user.baseRole !== 'barber',
  });
  const unreadNotif = notifQuery.data?.unreadCount ?? 0;

  function exitImpersonation() {
    clearSession();
    queryClient.clear();
    showToast('Keluar dari mode View as Tenant.', 'info');
    navigate('/superadmin/tenants', { replace: true });
  }

  const sub = me.subscription;
  const role = me.user.baseRole;
  const isCashier = role === 'cashier';
  const isBarber = role === 'barber';
  const visibleDesktopNav = DESKTOP_NAV.filter((item) => item.roles.includes(role));

  const isPosPage = pathname.startsWith('/pos');
  const isFullBleed =
    FULL_BLEED_PATHS.includes(pathname) || pathname.startsWith('/customers/');
  const pageMeta = getPageMeta(pathname, role);

  const criticalBanner = me.impersonation.active
    ? {
        tone: 'blue' as const,
        text: `Mode Super Admin (Read-Only) · ${me.tenant.name}`,
        cta: null,
        impersonationExit: true,
        dismissible: false,
      }
    : sub.status === 'suspended'
      ? {
          tone: 'danger' as const,
          text: 'Akun Suspended (Read-Only)',
          cta: role === 'owner' ? { to: '/billing', label: 'Aktifkan' } : null,
          impersonationExit: false,
          dismissible: false,
        }
      : sub.status === 'grace_period'
        ? {
            tone: 'warning' as const,
            text: 'Masa Tenggang Langganan — segera perpanjang',
            cta: role === 'owner' ? { to: '/billing', label: 'Perpanjang' } : null,
            impersonationExit: false,
            dismissible: false,
          }
        : !bannerDismissed && sub.status === 'trial' && sub.trialEndsAt
          ? {
              tone: 'trial' as const,
              text: `Free Trial ${sub.planName} · s/d ${new Date(sub.trialEndsAt).toLocaleDateString('id-ID')}`,
              cta: role === 'owner' ? { to: '/billing', label: 'Pilih Paket' } : null,
              impersonationExit: false,
              dismissible: true,
            }
          : null;

  const topOffset = criticalBanner ? 44 : 0;
  const shellStyle = {
    '--app-top-offset': topOffset > 0 ? `calc(${topOffset}px + env(safe-area-inset-top, 0px))` : '0px',
    '--header-safe-pad': topOffset > 0 ? '0px' : 'env(safe-area-inset-top, 0px)',
  } as CSSProperties;

  return (
    <div className="min-h-screen bg-canvas text-ink lg:flex" style={shellStyle}>
      {/* Desktop Sidebar (>= 1024px) */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-64 lg:flex-col lg:bg-brand-900 lg:text-white print:hidden">
        <div className="barber-stripe h-1 shrink-0" />
        <div className="flex items-center gap-3 px-5 py-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black text-amber-400 ring-1 ring-amber-400/30">
            <Scissors className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="font-display truncate text-base font-bold text-white">{me.tenant.name}</p>
            <p className="truncate text-[10px] uppercase tracking-[0.14em] text-stone-400">
              {isCashier
                ? 'Mode Kasir'
                : isBarber
                  ? 'Portal Barber'
                  : `Paket ${sub.planName}${me.tenant.isDemo ? ' · Demo' : ''}`}
            </p>
          </div>
        </div>

        {/* Branch Selector */}
        {me.branches.length > 0 && !isBarber && (
          <div className="px-4 pb-3">
            <div className="relative">
              <Building2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-amber-400" />
              <select
                value={activeBranchId}
                onChange={(e) => setActiveBranchId(e.target.value)}
                aria-label="Pilih Cabang Aktif"
                className="min-h-[40px] w-full rounded-xl border border-white/10 bg-white/5 py-2 pl-8 pr-3 text-xs font-semibold text-stone-100 focus:border-amber-400 focus:outline-none"
              >
                {me.branches.map((b) => (
                  <option key={b.id} value={b.id} className="text-ink">
                    {b.name} {b.isArchivedByPlan ? '(Read-Only)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Prominent New Transaction CTA for Branch Manager only (Owner monitors without POS) */}
        {role === 'branch_manager' && (
          <div className="px-4 pb-3">
            <button
              type="button"
              onClick={() => navigate('/pos')}
              className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition active:scale-[0.98] ${
                isPosPage
                  ? 'bg-brand-700 ring-2 ring-amber-400/60'
                  : 'bg-brand-600 hover:bg-brand-700'
              }`}
            >
              <Plus className="h-4 w-4 stroke-[2.5]" />
              <span>Transaksi Baru</span>
            </button>
          </div>
        )}

        <nav aria-label="Menu desktop" className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
          {visibleDesktopNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex min-h-[40px] items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition ${
                    isActive || (isBarber && item.to === '/barber' && pathname === '/')
                      ? 'bg-white/10 text-amber-400'
                      : 'text-stone-300 hover:bg-white/5 hover:text-white'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="flex-1 truncate">{item.label}</span>
                {item.to === '/approvals' && unreadNotif > 0 && (
                  <span className="rounded-full bg-danger px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {unreadNotif}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="space-y-2.5 border-t border-white/10 px-4 py-3.5">
          <div className="px-1">
            <p className="truncate text-xs font-semibold text-stone-200">{me.user.name}</p>
            <p className="truncate text-[11px] text-stone-400">{me.user.email}</p>
          </div>
          {me.impersonation.active ? (
            <button
              type="button"
              onClick={exitImpersonation}
              className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-blue-500/20 px-3 text-xs font-semibold text-blue-200 ring-1 ring-blue-400/30 transition hover:bg-blue-500/30"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span>Kembali ke Super Admin</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void logout()}
              className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-white/10 px-3 text-xs font-semibold text-stone-200 transition hover:bg-white/15"
            >
              <LogOut className="h-3.5 w-3.5 text-amber-400" />
              <span>Keluar</span>
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col lg:pl-64 print:pl-0">
        {criticalBanner && (
          <div className="pt-safe sticky top-0 z-40 bg-brand-900 print:hidden">
            <div
              style={{ height: 44 }}
              className={`flex items-center justify-between gap-2 border-b px-3 text-xs text-white ${
                criticalBanner.tone === 'danger'
                  ? 'border-red-500/40 bg-red-950/90'
                  : criticalBanner.tone === 'blue'
                    ? 'border-blue-500/40 bg-blue-950/90'
                    : 'border-amber-500/20 bg-brand-900'
              }`}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                {criticalBanner.tone === 'danger' ? (
                  <Lock className="h-3.5 w-3.5 shrink-0 text-red-400" />
                ) : criticalBanner.tone === 'blue' ? (
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-blue-300" />
                ) : criticalBanner.tone === 'warning' ? (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                ) : (
                  <Crown className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                )}
                <span className="truncate text-[11px] font-medium text-stone-100">
                  {criticalBanner.text}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {criticalBanner.impersonationExit && (
                  <button
                    type="button"
                    onClick={exitImpersonation}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-amber-400 px-2.5 text-[11px] font-extrabold text-brand-950 transition hover:bg-amber-300"
                  >
                    <ArrowLeftRight className="h-3 w-3" />
                    Kembali ke Super Admin
                  </button>
                )}
                {criticalBanner.cta && (
                  <Link
                    to={criticalBanner.cta.to}
                    className="inline-flex min-h-[34px] items-center rounded-lg bg-amber-400 px-2.5 text-[11px] font-extrabold text-brand-950 transition hover:bg-amber-300"
                  >
                    {criticalBanner.cta.label}
                  </Link>
                )}
                {criticalBanner.dismissible && (
                  <button
                    type="button"
                    onClick={() => setBannerDismissed(true)}
                    aria-label="Tutup banner"
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-stone-300 hover:bg-white/15 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Automatic Mobile-First Sticky PageHeader for standard sub-pages */}
        {!isFullBleed && pageMeta && (
          <PageHeader
            title={pageMeta.title}
            subtitle={activeBranch ? activeBranch.name : me.tenant.name}
            backTo={pageMeta.backTo}
            hideBackOnDesktop={pageMeta.backTo === '/more'}
            rightSlot={
              me.branches.length > 1 && !isBarber ? (
                <select
                  value={activeBranchId}
                  onChange={(e) => setActiveBranchId(e.target.value)}
                  aria-label="Cabang aktif"
                  className="min-h-[40px] max-w-[150px] truncate rounded-xl border border-stone-200 bg-white px-2.5 text-xs font-semibold text-brand-900 shadow-sm focus:border-brand-600 focus:outline-none lg:hidden"
                >
                  {me.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              ) : undefined
            }
          />
        )}

        <main className={`flex-1 ${isPosPage ? 'pb-6' : 'pb-24 lg:pb-8'} print:pb-0`}>
          {isFullBleed ? (
            children
          ) : (
            <div className="mx-auto w-full max-w-5xl px-4 py-4 lg:px-6 print:max-w-none print:px-0">
              {children}
            </div>
          )}
        </main>
      </div>

      {!isPosPage && (
        <BottomNav role={role} unreadNotif={unreadNotif} onLogout={() => void logout()} />
      )}
    </div>
  );
}
