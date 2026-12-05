import type { BaseRole } from '@barbersuite/shared';
import { useQuery } from '@tanstack/react-query';
import { Loader2, LogOut } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/Button';
import { AccessDeniedState, ErrorState } from '@/components/ui/StateViews';
import { ApprovalsPage } from '@/features/approvals/ApprovalsPage';
import { AttendancePage } from '@/features/attendance/AttendancePage';
import { AuditLogPage } from '@/features/audit/AuditLogPage';
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { RegisterPage } from '@/features/auth/RegisterPage';
import { SuperAdminLoginPage } from '@/features/auth/SuperAdminLoginPage';
import { BarberPortalPage } from '@/features/barber-portal/BarberPortalPage';
import { BarbersPage } from '@/features/barbers/BarbersPage';
import { BillingPage } from '@/features/billing/BillingPage';
import { PublicBookingPage } from '@/features/booking-public/PublicBookingPage';
import { BranchesPage } from '@/features/branches/BranchesPage';
import { CustomerDetailPage } from '@/features/customers/CustomerDetailPage';
import { CustomersPage } from '@/features/customers/CustomersPage';
import { OverviewPage } from '@/features/dashboard/OverviewPage';
import { EnterprisePage } from '@/features/enterprise/EnterprisePage';
import { ExpensesPage } from '@/features/expenses/ExpensesPage';
import { InventoryPage } from '@/features/inventory/InventoryPage';
import { MorePage } from '@/features/more/MorePage';
import { PackagesPage } from '@/features/packages/PackagesPage';
import { PayrollPage } from '@/features/payroll/PayrollPage';
import { PosPage } from '@/features/pos/PosPage';
import { TransactionsPage } from '@/features/pos/TransactionsPage';
import { QueuePage } from '@/features/queue-tv/QueuePage';
import { TvQueueDisplayPage } from '@/features/queue-tv/TvQueueDisplayPage';
import { ReportsPage } from '@/features/reports/ReportsPage';
import { ServicesPage } from '@/features/services/ServicesPage';
import { ShiftsPage } from '@/features/shifts/ShiftsPage';
import { SuperAdminDashboardPage } from '@/features/superadmin/SuperAdminDashboardPage';
import { SuperAdminInvoicesPage } from '@/features/superadmin/SuperAdminInvoicesPage';
import { SuperAdminLayout } from '@/features/superadmin/SuperAdminLayout';
import { SuperAdminPlansPage } from '@/features/superadmin/SuperAdminPlansPage';
import { SuperAdminSettingsPage } from '@/features/superadmin/SuperAdminSettingsPage';
import { SuperAdminTenantsPage } from '@/features/superadmin/SuperAdminTenantsPage';
import { UsersPage } from '@/features/users/UsersPage';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { BARBER_ONLY, MGMT_ROLES, OPS_ROLES, OWNER_ONLY } from '@/lib/navigation';
import { type MeResponse, useAuthStore } from '@/stores/authStore';

function RequireRole({
  role,
  allowed,
  children,
}: {
  role: BaseRole;
  allowed: BaseRole[];
  children: ReactNode;
}) {
  if (!allowed.includes(role)) {
    const homeTo = role === 'barber' ? '/barber' : role === 'cashier' ? '/pos' : '/';
    return <AccessDeniedState homeTo={homeTo} />;
  }
  return <>{children}</>;
}

function ProtectedWorkspace() {
  const session = useAuthStore((s) => s.session);
  const clearSession = useAuthStore((s) => s.clearSession);

  const meQuery = useQuery({
    queryKey: ['auth', 'me', session?.accessToken],
    queryFn: () => apiFetch<MeResponse>('/api/v1/auth/me'),
    enabled: Boolean(session?.accessToken),
    retry: 1,
  });

  const isAuthInvalid =
    meQuery.error instanceof ApiRequestError &&
    (meQuery.error.status === 401 || meQuery.error.code === 'USER_NOT_FOUND');

  // Never mutate auth state synchronously during render; only clear on confirmed 401.
  useEffect(() => {
    if (isAuthInvalid) {
      clearSession();
    }
  }, [isAuthInvalid, clearSession]);

  if (!session?.accessToken || isAuthInvalid) {
    return <Navigate to="/login" replace />;
  }

  if (meQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="flex items-center gap-2.5 text-sm font-medium text-muted">
          <Loader2 className="h-5 w-5 animate-spin text-brand-600" />
          Memuat ruang kerja barbershop...
        </div>
      </div>
    );
  }

  if (meQuery.isError || !meQuery.data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
        <div className="w-full max-w-sm space-y-3">
          <ErrorState
            error={meQuery.error}
            onRetry={() => void meQuery.refetch()}
            retrying={meQuery.isFetching}
          />
          <Button
            variant="ghost"
            fullWidth
            leftIcon={<LogOut className="h-4 w-4" />}
            onClick={() => clearSession()}
          >
            Keluar ke Halaman Login
          </Button>
        </div>
      </div>
    );
  }

  const me = meQuery.data;
  const role = me.user.baseRole;

  return (
    <AppShell me={me}>
      <Routes>
        <Route
          path="/"
          element={
            role === 'barber' ? (
              <BarberPortalPage />
            ) : role === 'cashier' ? (
              <Navigate to="/pos" replace />
            ) : (
              <OverviewPage me={me} />
            )
          }
        />
        <Route
          path="/more"
          element={
            <RequireRole role={role} allowed={OPS_ROLES}>
              <MorePage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/barber"
          element={
            <RequireRole role={role} allowed={BARBER_ONLY}>
              <BarberPortalPage />
            </RequireRole>
          }
        />
        <Route
          path="/pos"
          element={
            <RequireRole role={role} allowed={['branch_manager', 'cashier']}>
              <PosPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/queue"
          element={
            <RequireRole role={role} allowed={OPS_ROLES}>
              <QueuePage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/transactions"
          element={
            <RequireRole role={role} allowed={OPS_ROLES}>
              <TransactionsPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/shifts"
          element={
            <RequireRole role={role} allowed={OPS_ROLES}>
              <ShiftsPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/expenses"
          element={
            <RequireRole role={role} allowed={OPS_ROLES}>
              <ExpensesPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/reports"
          element={
            <RequireRole role={role} allowed={MGMT_ROLES}>
              <ReportsPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/payroll"
          element={
            <RequireRole role={role} allowed={MGMT_ROLES}>
              <PayrollPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/inventory"
          element={
            <RequireRole role={role} allowed={MGMT_ROLES}>
              <InventoryPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/packages"
          element={
            <RequireRole role={role} allowed={OPS_ROLES}>
              <PackagesPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/attendance"
          element={
            <RequireRole role={role} allowed={MGMT_ROLES}>
              <AttendancePage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/approvals"
          element={
            <RequireRole role={role} allowed={OPS_ROLES}>
              <ApprovalsPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/branches"
          element={
            <RequireRole role={role} allowed={MGMT_ROLES}>
              <BranchesPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/users"
          element={
            <RequireRole role={role} allowed={MGMT_ROLES}>
              <UsersPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/services"
          element={
            <RequireRole role={role} allowed={MGMT_ROLES}>
              <ServicesPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/barbers"
          element={
            <RequireRole role={role} allowed={MGMT_ROLES}>
              <BarbersPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/customers"
          element={
            <RequireRole role={role} allowed={OPS_ROLES}>
              <CustomersPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/customers/:customerId"
          element={
            <RequireRole role={role} allowed={OPS_ROLES}>
              <CustomerDetailPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/audit"
          element={
            <RequireRole role={role} allowed={MGMT_ROLES}>
              <AuditLogPage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/enterprise"
          element={
            <RequireRole role={role} allowed={OWNER_ONLY}>
              <EnterprisePage me={me} />
            </RequireRole>
          }
        />
        <Route
          path="/billing"
          element={
            <RequireRole role={role} allowed={OWNER_ONLY}>
              <BillingPage me={me} />
            </RequireRole>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/book/:slug" element={<PublicBookingPage />} />
      <Route path="/tv/:slug" element={<TvQueueDisplayPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/superadmin/login" element={<SuperAdminLoginPage />} />
      <Route
        path="/superadmin/*"
        element={
          <SuperAdminLayout>
            <Routes>
              <Route path="dashboard" element={<SuperAdminDashboardPage />} />
              <Route path="invoices" element={<SuperAdminInvoicesPage />} />
              <Route path="tenants" element={<SuperAdminTenantsPage />} />
              <Route path="plans" element={<SuperAdminPlansPage />} />
              <Route path="settings" element={<SuperAdminSettingsPage />} />
              <Route path="*" element={<Navigate to="/superadmin/dashboard" replace />} />
            </Routes>
          </SuperAdminLayout>
        }
      />
      <Route path="/*" element={<ProtectedWorkspace />} />
    </Routes>
  );
}
