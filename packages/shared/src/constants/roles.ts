export type BaseRole = 'owner' | 'branch_manager' | 'cashier' | 'barber';
export type BranchRole = BaseRole | 'custom';

export type SubscriptionStatus = 'trial' | 'active' | 'grace_period' | 'suspended';
export type BillingCycle = 'monthly' | 'yearly';
export type InvoiceType = 'new' | 'renewal' | 'upgrade' | 'addon_branch';
export type InvoiceStatus = 'pending' | 'paid' | 'rejected' | 'expired';

export type DiscountType = 'amount' | 'percent';
export type PaymentMethod = 'cash' | 'transfer' | 'qris' | 'split';

export type PermissionKey =
  | 'billing.manage'
  | 'branches.read'
  | 'branches.write'
  | 'users.read'
  | 'users.write'
  | 'services.read'
  | 'services.write'
  | 'products.read'
  | 'products.write'
  | 'inventory.manage'
  | 'barbers.read'
  | 'barbers.write'
  | 'barbers.payroll'
  | 'customers.read'
  | 'customers.write'
  | 'pos.operate'
  | 'pos.void'
  | 'shifts.operate'
  | 'expenses.read'
  | 'expenses.write'
  | 'reports.branch'
  | 'reports.consolidated'
  | 'approvals.review'
  | 'audit.read'
  | 'barber_portal.self';

export const ROLE_PERMISSIONS: Record<BaseRole, PermissionKey[]> = {
  owner: [
    'billing.manage',
    'branches.read',
    'branches.write',
    'users.read',
    'users.write',
    'services.read',
    'services.write',
    'products.read',
    'products.write',
    'inventory.manage',
    'barbers.read',
    'barbers.write',
    'barbers.payroll',
    'customers.read',
    'customers.write',
    'pos.operate',
    'pos.void',
    'shifts.operate',
    'expenses.read',
    'expenses.write',
    'reports.branch',
    'reports.consolidated',
    'approvals.review',
    'audit.read',
  ],
  branch_manager: [
    'branches.read',
    'users.read',
    'users.write',
    'services.read',
    'services.write',
    'products.read',
    'products.write',
    'inventory.manage',
    'barbers.read',
    'barbers.write',
    'barbers.payroll',
    'customers.read',
    'customers.write',
    'pos.operate',
    'pos.void',
    'shifts.operate',
    'expenses.read',
    'expenses.write',
    'reports.branch',
    'approvals.review',
    'audit.read',
  ],
  cashier: [
    'branches.read',
    'services.read',
    'products.read',
    'barbers.read',
    'customers.read',
    'customers.write',
    'pos.operate',
    'shifts.operate',
    'expenses.write',
  ],
  barber: ['branches.read', 'barber_portal.self'],
};

export function hasRolePermission(role: BaseRole, permission: PermissionKey): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
