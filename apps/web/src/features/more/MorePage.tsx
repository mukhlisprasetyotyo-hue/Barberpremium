import type { BaseRole } from '@barbersuite/shared';
import { useQuery } from '@tanstack/react-query';
import {
  Bell,
  Building2,
  CalendarClock,
  ChevronRight,
  Clock,
  CreditCard,
  Crown,
  Gift,
  LogOut,
  MapPin,
  Package,
  Receipt,
  ReceiptText,
  Scissors,
  Shield,
  Store,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { apiFetch } from '@/lib/apiClient';
import { roleLabel } from '@/lib/labels';
import { MGMT_ROLES, OPS_ROLES, OWNER_ONLY } from '@/lib/navigation';
import { useLogout } from '@/lib/useLogout';
import { type MeResponse, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';

interface MenuItem {
  to: string;
  title: string;
  desc: string;
  icon: typeof Receipt;
  roles: BaseRole[];
  badge?: string;
}

const GROUPS: Array<{ title: string; items: MenuItem[] }> = [
  {
    title: 'Operasional Harian',
    items: [
      {
        to: '/queue',
        title: 'Antrean & Booking Online',
        desc: 'Panggil antrean, booking masuk & layar TV',
        icon: CalendarClock,
        roles: ['branch_manager'], // already in Owner's & Cashier's BottomNav
      },
      {
        to: '/shifts',
        title: 'Shift Kasir',
        desc: 'Buka/tutup laci kas & selisih setoran',
        icon: Clock,
        roles: OPS_ROLES,
      },
      {
        to: '/transactions',
        title: 'Riwayat Transaksi',
        desc: 'Struk thermal, WhatsApp, cari & void',
        icon: Receipt,
        roles: MGMT_ROLES, // already in Cashier's BottomNav
      },
      {
        to: '/expenses',
        title: 'Pengeluaran',
        desc: 'Sewa, listrik, bahan & hitung Laba Bersih',
        icon: ReceiptText,
        roles: OPS_ROLES,
      },
      {
        to: '/customers',
        title: 'Pelanggan & CRM',
        desc: 'Stempel member, riwayat & follow-up WA',
        icon: Users,
        roles: ['cashier'], // already in Owner/BM BottomNav
      },
      {
        to: '/packages',
        title: 'Paket & Member',
        desc: 'Bundling kuota potong & redeem kunjungan',
        icon: Gift,
        roles: OPS_ROLES,
      },
      {
        to: '/approvals',
        title: 'Persetujuan & Alert',
        desc: 'Approval void jarak jauh & notifikasi',
        icon: Bell,
        roles: OPS_ROLES,
      },
    ],
  },
  {
    title: 'Katalog, Tim & Stok',
    items: [
      {
        to: '/services',
        title: 'Layanan & Harga',
        desc: 'Daftar layanan, durasi & harga per cabang',
        icon: Scissors,
        roles: MGMT_ROLES,
      },
      {
        to: '/barbers',
        title: 'Tim Barber',
        desc: 'Data kapster & skema komisi per layanan',
        icon: UserCheck,
        roles: MGMT_ROLES,
      },
      {
        to: '/payroll',
        title: 'Komisi & Payroll',
        desc: 'Kasbon, bonus & slip gaji barber',
        icon: Wallet,
        roles: MGMT_ROLES,
      },
      {
        to: '/inventory',
        title: 'Inventaris Stok',
        desc: 'Produk retail, stok cabang & stok minim',
        icon: Package,
        roles: MGMT_ROLES,
      },
      {
        to: '/attendance',
        title: 'Absensi GPS & Selfie',
        desc: 'Rekap kehadiran kapster per cabang',
        icon: MapPin,
        roles: MGMT_ROLES,
      },
    ],
  },
  {
    title: 'Cabang, SaaS & Keamanan',
    items: [
      {
        to: '/branches',
        title: 'Cabang, Branding & .bms',
        desc: 'Logo struk, QRIS statis, link booking & impor .bms',
        icon: Store,
        roles: MGMT_ROLES,
      },
      {
        to: '/users',
        title: 'Tim & Akses',
        desc: 'Akun kasir, kepala cabang, barber & reset password',
        icon: Users,
        roles: MGMT_ROLES,
      },
      {
        to: '/audit',
        title: 'Log Aktivitas (Audit)',
        desc: 'Pantau void, diskon & perubahan data',
        icon: Shield,
        roles: MGMT_ROLES,
      },
      {
        to: '/enterprise',
        title: 'Enterprise Hub',
        desc: 'Roaming barber, custom role, transfer stok & domain',
        icon: Crown,
        roles: OWNER_ONLY,
        badge: 'ENTERPRISE',
      },
      {
        to: '/billing',
        title: 'Langganan & Tagihan',
        desc: 'Upgrade paket, invoice manual & WA Super Admin',
        icon: CreditCard,
        roles: OWNER_ONLY,
      },
    ],
  },
];

export function MorePage({ me }: { me: MeResponse }) {
  const session = useAuthStore((s) => s.session);
  const setActiveBranchId = useAuthStore((s) => s.setActiveBranchId);
  const showToast = useUiStore((s) => s.showToast);
  const logout = useLogout();

  const activeBranchId = session?.activeBranchId ?? me.branches[0]?.id ?? '';
  const role = me.user.baseRole;

  const notifQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<{ unreadCount: number }>('/api/v1/notifications'),
    enabled: role !== 'barber',
  });
  const unreadNotif = notifQuery.data?.unreadCount ?? 0;

  const visibleGroups = GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => i.roles.includes(role)),
  })).filter((g) => g.items.length > 0);

  return (
    <div>
      <PageHeader title="Lainnya" subtitle={me.tenant.name} />

      <div className="mx-auto max-w-5xl space-y-5 px-4 py-4 lg:px-6">
        <Card className="space-y-3 border-brand-200 bg-gradient-to-r from-brand-50/70 to-white">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-900 text-amber-400">
                <Scissors className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate text-sm font-bold text-brand-900">{me.user.name}</p>
                  <Badge tone="brand">{roleLabel(role)}</Badge>
                </div>
                <p className="truncate text-xs text-muted">
                  Paket {me.subscription.planName}
                  {me.tenant.isDemo ? ' · Sandbox Demo' : ''}
                </p>
              </div>
            </div>
            {role === 'owner' && (
              <Link
                to="/billing"
                className="inline-flex min-h-[44px] shrink-0 items-center rounded-xl bg-brand-900 px-3.5 text-xs font-semibold text-amber-400 hover:bg-stone-800"
              >
                Paket
              </Link>
            )}
          </div>

          {me.branches.length > 1 && (
            <div className="relative pt-1">
              <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 pt-0.5 text-brand-600" />
              <select
                value={activeBranchId}
                onChange={(e) => {
                  setActiveBranchId(e.target.value);
                  showToast('Cabang aktif diperbarui.', 'info');
                }}
                aria-label="Pilih Cabang Aktif"
                className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white pl-9 pr-3 text-base font-semibold text-brand-900 focus:border-brand-600 focus:outline-none sm:text-xs"
              >
                {me.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    Cabang: {b.name} {b.isArchivedByPlan ? '(Read-Only)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </Card>

        {visibleGroups.map((group) => (
          <section key={group.title} className="space-y-2">
            <h2 className="px-1 text-[11px] font-bold uppercase tracking-wider text-muted">
              {group.title}
            </h2>
            <div className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isApprovals = item.to === '/approvals';
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="flex min-h-[60px] items-center gap-3 px-4 py-3.5 transition hover:bg-stone-50 active:bg-stone-100"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-900 text-amber-400">
                      <Icon className="h-[18px] w-[18px]" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-brand-900">{item.title}</p>
                        {item.badge && <Badge tone="warning">{item.badge}</Badge>}
                        {isApprovals && unreadNotif > 0 && (
                          <Badge tone="danger">{unreadNotif} baru</Badge>
                        )}
                      </div>
                      <p className="truncate text-xs text-muted">{item.desc}</p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />
                  </Link>
                );
              })}
            </div>
          </section>
        ))}

        <Button
          variant="outline"
          fullWidth
          leftIcon={<LogOut className="h-4 w-4 text-danger" />}
          onClick={() => void logout()}
          className="border-red-200 text-danger hover:bg-red-50"
        >
          Keluar dari Akun
        </Button>

        <div className="pt-1 text-center">
          <p className="text-xs font-semibold text-stone-500">BarberSuite Premium SaaS</p>
          <p className="text-[11px] text-stone-400">Multi-Cabang · Mobile-First Barbershop Suite</p>
        </div>
      </div>
    </div>
  );
}
