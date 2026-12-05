import {
  type FeatureKey,
  type PermissionKey,
  type PlanCode,
  type SubscriptionStatus,
  hasRolePermission,
} from '@barbersuite/shared';
import { and, count, eq } from 'drizzle-orm';
import type { MiddlewareHandler } from 'hono';
import {
  barbers,
  branches,
  plans,
  subscriptions,
  tenants,
  userBranchRoles,
  users,
} from '../db/schema/index.js';
import { AppError } from '../lib/errors.js';
import { verifyAccessToken, verifySuperAdminToken } from '../lib/jwt.js';
import type { AppEnvHono } from './context.js';

const GRACE_PERIOD_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export function computeEffectiveSubscriptionStatus(sub: {
  status: string;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
}): SubscriptionStatus {
  const now = Date.now();
  const baseStatus = sub.status as SubscriptionStatus;

  if (baseStatus === 'suspended') {
    return 'suspended';
  }

  const expiry = baseStatus === 'trial' ? sub.trialEndsAt : sub.currentPeriodEnd;
  if (!expiry) {
    return baseStatus;
  }

  const diffMs = now - expiry.getTime();
  if (diffMs <= 0) {
    return baseStatus;
  }

  if (diffMs <= GRACE_PERIOD_DAYS * DAY_MS) {
    return 'grace_period';
  }

  return 'suspended';
}

function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue) return null;
  const [scheme, token] = headerValue.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token.trim();
}

export const authMiddleware: MiddlewareHandler<AppEnvHono> = async (c, next) => {
  const token = extractBearerToken(c.req.header('Authorization'));
  if (!token) {
    throw new AppError(401, 'UNAUTHORIZED', 'Token autentikasi tidak ditemukan.');
  }

  try {
    const claims = await verifyAccessToken(token);
    c.set('authUser', {
      userId: claims.sub,
      tenantId: claims.tenantId,
      baseRole: claims.baseRole,
      isImpersonating: Boolean(claims.isImpersonating),
      impersonatedByAdminId: claims.impersonatedByAdminId,
    });
  } catch {
    throw new AppError(401, 'INVALID_TOKEN', 'Sesi login tidak valid atau telah kedaluwarsa.');
  }

  await next();
};

export const superAdminAuthMiddleware: MiddlewareHandler<AppEnvHono> = async (c, next) => {
  const token = extractBearerToken(c.req.header('Authorization'));
  if (!token) {
    throw new AppError(401, 'UNAUTHORIZED', 'Token Super Admin tidak ditemukan.');
  }

  try {
    const claims = await verifySuperAdminToken(token);
    c.set('superAdmin', {
      adminId: claims.sub,
      email: claims.email,
    });
  } catch {
    throw new AppError(401, 'INVALID_SUPERADMIN_TOKEN', 'Token Super Admin tidak valid.');
  }

  await next();
};

export const tenantContextMiddleware: MiddlewareHandler<AppEnvHono> = async (c, next) => {
  const authUser = c.get('authUser');
  if (!authUser) {
    throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi diperlukan.');
  }

  const db = c.get('db');

  const rows = await db
    .select({
      tenant: tenants,
      subscription: subscriptions,
      plan: plans,
    })
    .from(tenants)
    .innerJoin(subscriptions, eq(subscriptions.tenantId, tenants.id))
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(eq(tenants.id, authUser.tenantId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    throw new AppError(403, 'TENANT_NOT_FOUND', 'Tenant atau langganan tidak ditemukan.');
  }

  const effectiveStatus = computeEffectiveSubscriptionStatus(row.subscription);
  const baseMaxBranches = row.plan.limitsJson.max_branches;
  const effectiveMaxBranches =
    baseMaxBranches === -1 ? -1 : baseMaxBranches + row.subscription.addonBranchesCount;

  c.set('tenantCtx', {
    tenantId: row.tenant.id,
    name: row.tenant.name,
    slug: row.tenant.slug,
    isDemo: row.tenant.isDemo,
    subscription: {
      subscriptionId: row.subscription.id,
      planId: row.plan.id,
      planCode: row.plan.code as PlanCode,
      planName: row.plan.name,
      status: effectiveStatus,
      billingCycle: row.subscription.billingCycle as 'monthly' | 'yearly',
      addonBranchesCount: row.subscription.addonBranchesCount,
      trialEndsAt: row.subscription.trialEndsAt?.toISOString() ?? null,
      currentPeriodEnd: row.subscription.currentPeriodEnd?.toISOString() ?? null,
      effectiveLimits: {
        ...row.plan.limitsJson,
        max_branches: effectiveMaxBranches,
      },
      features: row.plan.featuresJson,
    },
  });

  await next();
};

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const subscriptionGuardMiddleware: MiddlewareHandler<AppEnvHono> = async (c, next) => {
  const authUser = c.get('authUser');
  const tenantCtx = c.get('tenantCtx');
  if (!authUser || !tenantCtx) {
    throw new AppError(401, 'UNAUTHORIZED', 'Konteks tenant belum tersedia.');
  }

  const isWrite = WRITE_METHODS.has(c.req.method.toUpperCase());

  if (authUser.isImpersonating && isWrite) {
    throw new AppError(
      403,
      'IMPERSONATION_READ_ONLY',
      'Mode View as Tenant (Super Admin) bersifat read-only dan tidak dapat mengubah data.',
    );
  }

  const isBillingEndpoint = c.req.path.startsWith('/api/v1/billing');
  if (tenantCtx.subscription.status === 'suspended' && isWrite && !isBillingEndpoint) {
    throw new AppError(
      402,
      'SUBSCRIPTION_SUSPENDED',
      'Masa langganan telah berakhir (Suspended). Silakan perpanjang paket melalui halaman Billing & WhatsApp Admin.',
    );
  }

  if (tenantCtx.subscription.status === 'grace_period') {
    c.header('X-Subscription-Warning', 'grace_period');
  }

  await next();
};

export function featureGateMiddleware(feature: FeatureKey): MiddlewareHandler<AppEnvHono> {
  return async (c, next) => {
    const tenantCtx = c.get('tenantCtx');
    if (!tenantCtx) {
      throw new AppError(401, 'UNAUTHORIZED', 'Konteks tenant belum tersedia.');
    }

    if (!tenantCtx.subscription.features[feature]) {
      throw new AppError(
        403,
        'FEATURE_UPGRADE_REQUIRED',
        `Fitur ini tidak tersedia pada paket ${tenantCtx.subscription.planName}. Silakan upgrade paket Anda.`,
        { feature, currentPlan: tenantCtx.subscription.planCode },
      );
    }

    await next();
  };
}

export function quotaCheckMiddleware(
  resource: 'branches' | 'users' | 'barbers',
): MiddlewareHandler<AppEnvHono> {
  return async (c, next) => {
    const tenantCtx = c.get('tenantCtx');
    if (!tenantCtx) {
      throw new AppError(401, 'UNAUTHORIZED', 'Konteks tenant belum tersedia.');
    }

    const db = c.get('db');
    const limits = tenantCtx.subscription.effectiveLimits;

    if (resource === 'branches') {
      const limit = limits.max_branches;
      if (limit !== -1) {
        const [{ total }] = await db
          .select({ total: count() })
          .from(branches)
          .where(
            and(
              eq(branches.tenantId, tenantCtx.tenantId),
              eq(branches.isDeleted, false),
              eq(branches.isArchivedByPlan, false),
            ),
          );
        if (Number(total) >= limit) {
          throw new AppError(
            403,
            'QUOTA_EXCEEDED',
            `Kuota cabang paket ${tenantCtx.subscription.planName} (${limit} cabang) sudah penuh. Silakan upgrade paket atau tambah add-on cabang.`,
            { resource, limit, current: Number(total) },
          );
        }
      }
    }

    if (resource === 'users') {
      const limit = limits.max_users;
      if (limit !== -1) {
        const [{ total }] = await db
          .select({ total: count() })
          .from(users)
          .where(
            and(
              eq(users.tenantId, tenantCtx.tenantId),
              eq(users.isActive, true),
              eq(users.isArchivedByPlan, false),
            ),
          );
        if (Number(total) >= limit) {
          throw new AppError(
            403,
            'QUOTA_EXCEEDED',
            `Kuota user paket ${tenantCtx.subscription.planName} (${limit} user) sudah penuh. Silakan upgrade paket.`,
            { resource, limit, current: Number(total) },
          );
        }
      }
    }

    if (resource === 'barbers') {
      const limit = limits.max_barbers;
      if (limit !== -1) {
        const [{ total }] = await db
          .select({ total: count() })
          .from(barbers)
          .where(
            and(
              eq(barbers.tenantId, tenantCtx.tenantId),
              eq(barbers.isDeleted, false),
              eq(barbers.isActive, true),
            ),
          );
        if (Number(total) >= limit) {
          throw new AppError(
            403,
            'QUOTA_EXCEEDED',
            `Kuota barber paket ${tenantCtx.subscription.planName} (${limit} barber) sudah penuh. Silakan upgrade paket.`,
            { resource, limit, current: Number(total) },
          );
        }
      }
    }

    await next();
  };
}

export function rbacMiddleware(permission: PermissionKey): MiddlewareHandler<AppEnvHono> {
  return async (c, next) => {
    const authUser = c.get('authUser');
    if (!authUser) {
      throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi diperlukan.');
    }

    if (!hasRolePermission(authUser.baseRole, permission)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Peran akun Anda tidak memiliki izin untuk mengakses aksi ini.',
        { permission, role: authUser.baseRole },
      );
    }

    await next();
  };
}

export function branchScopeMiddleware(paramName = 'branchId'): MiddlewareHandler<AppEnvHono> {
  return async (c, next) => {
    const authUser = c.get('authUser');
    const tenantCtx = c.get('tenantCtx');
    if (!authUser || !tenantCtx) {
      throw new AppError(401, 'UNAUTHORIZED', 'Konteks autentikasi belum tersedia.');
    }

    const branchId = c.req.param(paramName) ?? c.req.header('X-Branch-Id');
    if (!branchId) {
      throw new AppError(400, 'BRANCH_ID_REQUIRED', 'Cabang aktif (branchId) wajib disertakan.');
    }

    const db = c.get('db');
    const [branch] = await db
      .select()
      .from(branches)
      .where(
        and(
          eq(branches.id, branchId),
          eq(branches.tenantId, tenantCtx.tenantId),
          eq(branches.isDeleted, false),
        ),
      )
      .limit(1);

    if (!branch) {
      throw new AppError(
        404,
        'BRANCH_NOT_FOUND',
        'Cabang tidak ditemukan atau bukan milik organisasi Anda.',
      );
    }

    const isWrite = WRITE_METHODS.has(c.req.method.toUpperCase());
    if (branch.isArchivedByPlan && isWrite) {
      throw new AppError(
        403,
        'BRANCH_ARCHIVED_BY_PLAN',
        'Cabang ini sedang dikunci (read-only) karena penyesuaian kuota paket. Upgrade paket untuk mengaktifkan kembali.',
      );
    }

    if (authUser.baseRole !== 'owner') {
      const assigned = await db
        .select()
        .from(userBranchRoles)
        .where(
          and(
            eq(userBranchRoles.tenantId, tenantCtx.tenantId),
            eq(userBranchRoles.userId, authUser.userId),
            eq(userBranchRoles.branchId, branchId),
          ),
        )
        .limit(1);

      if (assigned.length === 0) {
        throw new AppError(
          403,
          'BRANCH_ACCESS_DENIED',
          'Akun Anda tidak memiliki akses ke cabang ini.',
        );
      }
    }

    await next();
  };
}

/**
 * Reusable branch access check for routes where branchId comes from query/body instead of URL param.
 * Prevents a branch_manager or cashier assigned to Branch A from reading/writing Branch B in the same tenant.
 */
export async function assertBranchAccess(
  db: AppEnvHono['Variables']['db'],
  authUser: NonNullable<AppEnvHono['Variables']['authUser']>,
  tenantId: string,
  branchId: string,
  opts: { requireWrite?: boolean } = {},
): Promise<typeof branches.$inferSelect> {
  const [branch] = await db
    .select()
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.tenantId, tenantId), eq(branches.isDeleted, false)))
    .limit(1);

  if (!branch) {
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan atau bukan milik organisasi Anda.');
  }

  if (opts.requireWrite && branch.isArchivedByPlan) {
    throw new AppError(
      403,
      'BRANCH_ARCHIVED_BY_PLAN',
      'Cabang ini sedang dikunci (read-only) karena penyesuaian kuota paket.',
    );
  }

  if (authUser.baseRole !== 'owner') {
    const assigned = await db
      .select({ id: userBranchRoles.id })
      .from(userBranchRoles)
      .where(
        and(
          eq(userBranchRoles.tenantId, tenantId),
          eq(userBranchRoles.userId, authUser.userId),
          eq(userBranchRoles.branchId, branchId),
        ),
      )
      .limit(1);

    if (assigned.length === 0) {
      throw new AppError(
        403,
        'BRANCH_ACCESS_DENIED',
        'Akun Anda tidak memiliki izin mengakses cabang ini.',
      );
    }
  }

  return branch;
}
