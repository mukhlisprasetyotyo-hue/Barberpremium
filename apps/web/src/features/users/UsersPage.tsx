import type { BaseRole } from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Crown, KeyRound, UserPlus, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FilterChips, PageActions, SectionTitle } from '@/components/ui/FilterChips';
import { Input } from '@/components/ui/Input';
import { BottomSheet } from '@/components/ui/Modal';
import { SearchInput } from '@/components/ui/SearchInput';
import { Select } from '@/components/ui/Select';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/StateViews';
import { TempPasswordDialog } from '@/components/ui/TempPasswordDialog';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { roleLabel } from '@/lib/labels';
import type { MeResponse } from '@/stores/authStore';
import { confirmDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';

interface UserRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  baseRole: BaseRole;
  isActive: boolean;
  assignments: Array<{ branchId: string | null; branchName: string | null; role: string }>;
}

interface UsersResponse {
  users: UserRow[];
  quota: { activeCount: number; maxUsers: number };
}

type RoleFilter = 'all' | BaseRole;

export function UsersPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');

  // Create Staff Sheet state
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [baseRole, setBaseRole] = useState<'cashier' | 'branch_manager' | 'barber'>('cashier');
  const [barberId, setBarberId] = useState('');
  const [branchId, setBranchId] = useState(me.branches[0]?.id ?? '');

  // Per-row busy state + TempPasswordDialog state
  const [resettingUserId, setResettingUserId] = useState<string | null>(null);
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);
  const [tempPwdDialog, setTempPwdDialog] = useState<{
    email: string;
    password: string;
    recipientName: string;
    phone: string | null;
  } | null>(null);

  const query = useQuery({
    queryKey: ['users'],
    queryFn: () => apiFetch<UsersResponse>('/api/v1/users'),
  });

  const barbersQuery = useQuery({
    queryKey: ['barbers'],
    queryFn: () =>
      apiFetch<{ barbers: Array<{ id: string; name: string; branchName: string }> }>(
        '/api/v1/barbers',
      ),
    enabled: addOpen && baseRole === 'barber',
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/users', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim() || null,
          password,
          baseRole,
          barberId: baseRole === 'barber' ? barberId || null : null,
          branchIds: [branchId],
        }),
      }),
    onSuccess: () => {
      setName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setBaseRole('cashier');
      setBarberId('');
      setAddOpen(false);
      queryClient.invalidateQueries({ queryKey: ['users'] });
      showToast('Akun staf baru berhasil dibuat!', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal membuat akun staf.', 'error');
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ userId, isActive }: { userId: string; isActive: boolean }) => {
      setTogglingUserId(userId);
      return apiFetch(`/api/v1/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      });
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      showToast(
        variables.isActive ? 'Akun staf diaktifkan kembali.' : 'Akun staf dinonaktifkan.',
        'success',
      );
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal memperbarui status akun.', 'error');
    },
    onSettled: () => {
      setTogglingUserId(null);
    },
  });

  const resetPwdMutation = useMutation({
    mutationFn: (user: UserRow) => {
      setResettingUserId(user.id);
      return apiFetch<{ email: string; temporaryPassword: string }>(
        `/api/v1/users/${user.id}/reset-password`,
        { method: 'POST' },
      );
    },
    onSuccess: (data, user) => {
      setTempPwdDialog({
        email: data.email,
        password: data.temporaryPassword,
        recipientName: user.name,
        phone: user.phone,
      });
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal reset password.', 'error');
    },
    onSettled: () => {
      setResettingUserId(null);
    },
  });

  async function handleResetPassword(user: UserRow) {
    const ok = await confirmDialog({
      title: 'Reset Password Staf?',
      message:
        'Password lama staf ini tidak akan berlaku lagi dan digantikan dengan password sementara baru.',
      details: [
        { label: 'Nama Staf', value: user.name },
        { label: 'Email', value: user.email },
      ],
      confirmLabel: 'Buat Password Sementara',
      tone: 'warning',
    });
    if (ok) resetPwdMutation.mutate(user);
  }

  async function handleToggleActive(user: UserRow) {
    if (user.isActive) {
      const ok = await confirmDialog({
        title: 'Nonaktifkan Akun Staf?',
        message:
          'Staf ini tidak akan bisa masuk ke aplikasi sampai akunnya diaktifkan kembali.',
        details: [
          { label: 'Nama Staf', value: user.name },
          { label: 'Peran', value: roleLabel(user.baseRole) },
        ],
        confirmLabel: 'Ya, Nonaktifkan',
        tone: 'danger',
      });
      if (!ok) return;
    }
    toggleActiveMutation.mutate({ userId: user.id, isActive: !user.isActive });
  }

  const canManage = me.user.baseRole === 'owner' || me.user.baseRole === 'branch_manager';
  const isOwner = me.user.baseRole === 'owner';
  const canBranchManagerRole = me.subscription.features.branch_manager_role;
  const canBarberPortal = me.subscription.features.barber_portal;

  const quota = query.data?.quota;
  const isAtQuota =
    quota !== undefined && quota.maxUsers !== -1 && quota.activeCount >= quota.maxUsers;

  const allUsers = query.data?.users ?? [];
  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allUsers.filter((u) => {
      if (roleFilter !== 'all' && u.baseRole !== roleFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone ? u.phone.includes(q) : false)
      );
    });
  }, [allUsers, roleFilter, search]);

  return (
    <div className="space-y-5">
      <PageActions
        actions={
          <div className="flex items-center gap-2">
            {quota && (
              <Badge tone={isAtQuota ? 'warning' : 'brand'} className="tabular-nums">
                User: {quota.activeCount} /{' '}
                {quota.maxUsers === -1 ? 'Unlimited' : quota.maxUsers}
              </Badge>
            )}
            {canManage && (
              <Button
                size="sm"
                leftIcon={<UserPlus className="h-4 w-4" />}
                disabled={isAtQuota}
                onClick={() => setAddOpen(true)}
              >
                + Tambah Staf
              </Button>
            )}
          </div>
        }
      >
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Cari nama staf, email, atau nomor WA…"
        />
      </PageActions>

      <FilterChips
        options={[
          { value: 'all', label: 'Semua', count: allUsers.length },
          { value: 'owner', label: 'Pemilik' },
          { value: 'branch_manager', label: 'Kepala Cabang' },
          { value: 'cashier', label: 'Kasir' },
          { value: 'barber', label: 'Barber' },
        ]}
        value={roleFilter}
        onChange={setRoleFilter}
        ariaLabel="Filter peran pengguna"
      />

      {/* Quota Limit Banner */}
      {canManage && isAtQuota && quota && (
        <Card className="flex flex-col justify-between gap-3 border-amber-200 bg-amber-50/70 sm:flex-row sm:items-center">
          <div className="space-y-0.5">
            <p className="text-sm font-bold text-amber-950">
              Kuota akun pengguna paket {me.subscription.planName} penuh ({quota.activeCount}/
              {quota.maxUsers})
            </p>
            <p className="text-xs text-amber-900/80">
              {isOwner
                ? 'Upgrade paket langganan untuk menambah akun kasir, kepala cabang, atau portal barber.'
                : 'Hubungi Pemilik barbershop untuk menambah kuota akun staf.'}
            </p>
          </div>
          {isOwner && (
            <Link
              to="/billing"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-900 px-4 text-xs font-semibold text-amber-300 transition hover:bg-stone-800"
            >
              <Crown className="h-4 w-4" />
              Upgrade Paket
            </Link>
          )}
        </Card>
      )}

      {/* User List */}
      <div className="space-y-2.5">
        <SectionTitle>Daftar Pengguna Terdaftar</SectionTitle>

        {query.isLoading ? (
          <ListSkeleton rows={4} />
        ) : query.isError ? (
          <ErrorState
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : filteredUsers.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="Pengguna tidak ditemukan"
            description="Tidak ada akun staf yang cocok dengan filter atau kata kunci pencarian."
          />
        ) : (
          <Card padded={false} className="divide-y divide-stone-100 overflow-hidden">
            {filteredUsers.map((u) => {
              const isResetting = resetPwdMutation.isPending && resettingUserId === u.id;
              const isToggling = toggleActiveMutation.isPending && togglingUserId === u.id;
              return (
                <div
                  key={u.id}
                  className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-brand-900">{u.name}</span>
                      <Badge tone="brand">{roleLabel(u.baseRole)}</Badge>
                      <Badge tone={u.isActive ? 'success' : 'danger'}>
                        {u.isActive ? 'Aktif' : 'Nonaktif'}
                      </Badge>
                    </div>
                    <p className="truncate text-xs text-muted">
                      {u.email}
                      {u.phone ? ` • ${u.phone}` : ''} • Cabang:{' '}
                      <strong className="font-medium text-ink">
                        {u.baseRole === 'owner'
                          ? 'Semua Cabang'
                          : u.assignments.map((a) => a.branchName ?? '-').join(', ') || '-'}
                      </strong>
                    </p>
                  </div>

                  {canManage && u.baseRole !== 'owner' && (
                    <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={<KeyRound className="h-3.5 w-3.5" />}
                        loading={isResetting}
                        disabled={isToggling}
                        onClick={() => void handleResetPassword(u)}
                      >
                        Reset Password
                      </Button>
                      <Button
                        size="sm"
                        variant={u.isActive ? 'ghost' : 'success'}
                        loading={isToggling}
                        disabled={isResetting}
                        onClick={() => void handleToggleActive(u)}
                      >
                        {u.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </Card>
        )}
      </div>

      {/* BottomSheet: Create New Staff */}
      <BottomSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Tambah Akun Staf Baru"
        description="Buat akses login khusus kasir, kepala cabang, atau portal mandiri barber."
        footer={
          <div className="flex gap-2">
            <Button
              variant="ghost"
              fullWidth
              onClick={() => setAddOpen(false)}
              disabled={createMutation.isPending}
            >
              Batal
            </Button>
            <Button
              fullWidth
              leftIcon={<UserPlus className="h-4 w-4" />}
              disabled={
                name.trim().length < 2 ||
                !email.trim() ||
                password.length < 8 ||
                !branchId ||
                (baseRole === 'barber' && !barberId) ||
                (baseRole === 'branch_manager' && !canBranchManagerRole) ||
                (baseRole === 'barber' && !canBarberPortal)
              }
              loading={createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              Buat Akun Staf
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label="Nama Lengkap"
            placeholder="Mis. Andi (Kasir Kemang)"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label="Email Login"
            type="email"
            inputMode="email"
            placeholder="kasir@barbershopanda.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Input
            label="Password Awal"
            type="password"
            showPasswordToggle
            placeholder="Minimal 8 karakter"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Input
            label="No. WhatsApp (Opsional)"
            type="tel"
            inputMode="tel"
            placeholder="0812xxxxxxxx"
            hint="Diisi agar detail akun/reset password bisa dikirim 1-tap via WhatsApp."
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />

          <div className="space-y-2">
            <Select
              label="Peran (Role)"
              value={baseRole}
              onChange={(e) =>
                setBaseRole(e.target.value as 'cashier' | 'branch_manager' | 'barber')
              }
            >
              <option value="cashier">Kasir (POS & Shift)</option>
              {isOwner && (
                <option value="branch_manager" disabled={!canBranchManagerRole}>
                  Kepala Cabang {!canBranchManagerRole ? '(Paket Bisnis)' : ''}
                </option>
              )}
              <option value="barber" disabled={!canBarberPortal}>
                Portal Barber {!canBarberPortal ? '(Paket Bisnis)' : ''}
              </option>
            </Select>

            {(!canBranchManagerRole || !canBarberPortal) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
                <span>
                  Peran <strong>Kepala Cabang</strong> & <strong>Portal Barber</strong> tersedia
                  mulai Paket Bisnis.
                </span>
                {isOwner && (
                  <Link
                    to="/billing"
                    onClick={() => setAddOpen(false)}
                    className="font-bold text-brand-700 hover:underline"
                  >
                    Upgrade Paket →
                  </Link>
                )}
              </div>
            )}
          </div>

          <Select
            label="Cabang Penugasan"
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
          >
            {me.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>

          {baseRole === 'barber' && (
            <Select
              label="Tautkan ke Profil Barber"
              value={barberId}
              onChange={(e) => setBarberId(e.target.value)}
              hint="Diperlukan agar barber dapat absen GPS dan melihat komisi pribadinya."
            >
              <option value="">-- Pilih Profil Barber --</option>
              {barbersQuery.data?.barbers.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.branchName})
                </option>
              ))}
            </Select>
          )}
        </div>
      </BottomSheet>

      {/* Copyable & WhatsApp-shareable Temporary Password Dialog */}
      <TempPasswordDialog
        open={Boolean(tempPwdDialog)}
        onClose={() => setTempPwdDialog(null)}
        email={tempPwdDialog?.email ?? ''}
        password={tempPwdDialog?.password ?? ''}
        recipientName={tempPwdDialog?.recipientName}
        phone={tempPwdDialog?.phone}
      />
    </div>
  );
}
