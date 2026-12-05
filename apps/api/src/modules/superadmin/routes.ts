import {
  approveInvoiceSchema,
  normalizePhone,
  rejectInvoiceSchema,
  updatePlanSchema,
  updatePlatformBillingSettingsSchema,
  updateTenantSubscriptionSchema,
} from '@barbersuite/shared';
import { and, asc, count, desc, eq, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  auditLogs,
  branches,
  plans,
  platformSettings,
  refreshTokens,
  subscriptionInvoices,
  subscriptions,
  tenants,
  users,
} from '../../db/schema/index.js';
import { AppError } from '../../lib/errors.js';
import { signAccessToken } from '../../lib/jwt.js';
import { generateOpaqueToken, hashPassword } from '../../lib/password.js';
import type { AppEnvHono } from '../../middlewares/context.js';
import {
  computeEffectiveSubscriptionStatus,
  superAdminAuthMiddleware,
} from '../../middlewares/guards.js';
import { getPlatformBillingConfig, reconcileBranchPlanQuota } from '../billing/service.js';

export const superAdminRoutes = new Hono<AppEnvHono>();

superAdminRoutes.use('*', superAdminAuthMiddleware);

// 1. Platform Dashboard KPIs
superAdminRoutes.get('/dashboard', async (c) => {
  const db = c.get('db');

  const allTenantSubs = await db
    .select({
      tenantId: tenants.id,
      tenantName: tenants.name,
      isDemo: tenants.isDemo,
      status: subscriptions.status,
      trialEndsAt: subscriptions.trialEndsAt,
      currentPeriodEnd: subscriptions.currentPeriodEnd,
      planCode: plans.code,
      planName: plans.name,
    })
    .from(tenants)
    .innerJoin(subscriptions, eq(subscriptions.tenantId, tenants.id))
    .innerJoin(plans, eq(plans.id, subscriptions.planId));

  const realTenants = allTenantSubs.filter((t) => !t.isDemo);
  const statusCounts = { trial: 0, active: 0, grace_period: 0, suspended: 0 };
  for (const t of realTenants) {
    const eff = computeEffectiveSubscriptionStatus(t);
    statusCounts[eff] += 1;
  }

  const allInvoices = await db
    .select({
      id: subscriptionInvoices.id,
      invoiceNumber: subscriptionInvoices.invoiceNumber,
      amount: subscriptionInvoices.amount,
      status: subscriptionInvoices.status,
      billingCycle: subscriptionInvoices.billingCycle,
      addonBranchesCount: subscriptionInvoices.addonBranchesCount,
      waSentAt: subscriptionInvoices.waSentAt,
      verifiedAt: subscriptionInvoices.verifiedAt,
      createdAt: subscriptionInvoices.createdAt,
      tenantName: tenants.name,
      ownerEmail: tenants.ownerEmail,
      planName: plans.name,
    })
    .from(subscriptionInvoices)
    .innerJoin(tenants, eq(tenants.id, subscriptionInvoices.tenantId))
    .innerJoin(plans, eq(plans.id, subscriptionInvoices.planId))
    .orderBy(desc(subscriptionInvoices.createdAt));

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  let totalRevenueAllTime = 0;
  let totalRevenueThisMonth = 0;
  let pendingInvoicesCount = 0;

  for (const inv of allInvoices) {
    if (inv.status === 'pending') pendingInvoicesCount += 1;
    if (inv.status === 'paid') {
      totalRevenueAllTime += inv.amount;
      if (inv.verifiedAt && inv.verifiedAt >= monthStart) {
        totalRevenueThisMonth += inv.amount;
      }
    }
  }

  return c.json({
    kpis: {
      totalTenants: realTenants.length,
      ...statusCounts,
      pendingInvoicesCount,
      totalRevenueThisMonth,
      totalRevenueAllTime,
    },
    recentPendingInvoices: allInvoices.filter((i) => i.status === 'pending').slice(0, 10),
  });
});

// 2. List all tenants with subscription, branch counts & user counts
superAdminRoutes.get('/tenants', async (c) => {
  const db = c.get('db');
  const search = (c.req.query('q') ?? '').trim().toLowerCase();
  const statusFilter = c.req.query('status') ?? '';

  const rows = await db
    .select({
      tenant: tenants,
      subscription: subscriptions,
      plan: plans,
    })
    .from(tenants)
    .innerJoin(subscriptions, eq(subscriptions.tenantId, tenants.id))
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .orderBy(desc(tenants.createdAt));

  const branchCounts = await db
    .select({ tenantId: branches.tenantId, total: count() })
    .from(branches)
    .where(eq(branches.isDeleted, false))
    .groupBy(branches.tenantId);

  const archivedCounts = await db
    .select({ tenantId: branches.tenantId, total: count() })
    .from(branches)
    .where(and(eq(branches.isDeleted, false), eq(branches.isArchivedByPlan, true)))
    .groupBy(branches.tenantId);

  const userCounts = await db
    .select({ tenantId: users.tenantId, total: count() })
    .from(users)
    .where(eq(users.isActive, true))
    .groupBy(users.tenantId);

  const branchMap = new Map(branchCounts.map((r) => [r.tenantId, Number(r.total)]));
  const archivedMap = new Map(archivedCounts.map((r) => [r.tenantId, Number(r.total)]));
  const userMap = new Map(userCounts.map((r) => [r.tenantId, Number(r.total)]));

  const result = rows
    .map((r) => {
      const effectiveStatus = computeEffectiveSubscriptionStatus(r.subscription);
      return {
        id: r.tenant.id,
        name: r.tenant.name,
        slug: r.tenant.slug,
        ownerName: r.tenant.ownerName,
        ownerEmail: r.tenant.ownerEmail,
        ownerPhone: r.tenant.ownerPhone,
        isDemo: r.tenant.isDemo,
        createdAt: r.tenant.createdAt,
        branchCount: branchMap.get(r.tenant.id) ?? 0,
        archivedBranchCount: archivedMap.get(r.tenant.id) ?? 0,
        userCount: userMap.get(r.tenant.id) ?? 0,
        subscription: {
          id: r.subscription.id,
          planCode: r.plan.code,
          planName: r.plan.name,
          status: effectiveStatus,
          rawStatus: r.subscription.status,
          billingCycle: r.subscription.billingCycle,
          addonBranchesCount: r.subscription.addonBranchesCount,
          trialEndsAt: r.subscription.trialEndsAt,
          currentPeriodEnd: r.subscription.currentPeriodEnd,
          notes: r.subscription.notes,
        },
      };
    })
    .filter((item) => {
      if (statusFilter && item.subscription.status !== statusFilter) return false;
      if (
        search &&
        !item.name.toLowerCase().includes(search) &&
        !item.ownerEmail.toLowerCase().includes(search) &&
        !item.ownerName.toLowerCase().includes(search)
      ) {
        return false;
      }
      return true;
    });

  return c.json({ tenants: result });
});

// 3. Manually update tenant subscription (plan, status, suspend/unsuspend, addon branches, period)
superAdminRoutes.patch('/tenants/:tenantId/subscription', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = updateTenantSubscriptionSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data perubahan langganan tidak valid.', {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  const db = c.get('db');
  const superAdmin = c.get('superAdmin')!;
  const tenantId = c.req.param('tenantId');
  const input = parsed.data;

  const [existing] = await db
    .select({ subscription: subscriptions, plan: plans })
    .from(subscriptions)
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(eq(subscriptions.tenantId, tenantId))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'TENANT_NOT_FOUND', 'Langganan tenant tidak ditemukan.');
  }

  let targetPlan = existing.plan;
  if (input.planCode && input.planCode !== existing.plan.code) {
    const [foundPlan] = await db
      .select()
      .from(plans)
      .where(eq(plans.code, input.planCode))
      .limit(1);
    if (!foundPlan) {
      throw new AppError(404, 'PLAN_NOT_FOUND', 'Paket target tidak ditemukan.');
    }
    targetPlan = foundPlan;
  }

  const nextAddon =
    input.addonBranchesCount !== undefined
      ? targetPlan.addonBranchPriceMonthly > 0
        ? input.addonBranchesCount
        : 0
      : targetPlan.addonBranchPriceMonthly > 0
        ? existing.subscription.addonBranchesCount
        : 0;

  const nextStatus = input.status ?? existing.subscription.status;
  const now = new Date();
  const nextPeriodEnd = input.currentPeriodEnd
    ? new Date(input.currentPeriodEnd)
    : existing.subscription.currentPeriodEnd;

  const effectiveMaxBranches =
    targetPlan.limitsJson.max_branches === -1
      ? -1
      : targetPlan.limitsJson.max_branches + nextAddon;

  const reconciliation = await db.transaction(async (tx) => {
    await tx
      .update(subscriptions)
      .set({
        planId: targetPlan.id,
        status: nextStatus,
        billingCycle: input.billingCycle ?? existing.subscription.billingCycle,
        addonBranchesCount: nextAddon,
        currentPeriodEnd: nextPeriodEnd,
        suspendedAt: nextStatus === 'suspended' ? now : null,
        notes: input.notes !== undefined ? input.notes : existing.subscription.notes,
        updatedAt: now,
      })
      .where(eq(subscriptions.tenantId, tenantId));

    const branchChanges = await reconcileBranchPlanQuota(tx, tenantId, effectiveMaxBranches);

    await tx.insert(auditLogs).values({
      tenantId,
      actorRole: 'superadmin',
      action: 'superadmin_subscription_updated',
      entityType: 'subscription',
      entityId: existing.subscription.id,
      summary: `Super Admin (${superAdmin.email}) mengubah langganan ke paket ${targetPlan.name} (status: ${nextStatus}, add-on: +${nextAddon} cabang).`,
      metadataJson: {
        adminId: superAdmin.adminId,
        archivedBranchIds: branchChanges.archivedIds,
        restoredBranchIds: branchChanges.restoredIds,
      },
    });

    return branchChanges;
  });

  return c.json({
    ok: true,
    planCode: targetPlan.code,
    status: nextStatus,
    addonBranchesCount: nextAddon,
    effectiveMaxBranches,
    reconciliation,
  });
});

// 4. Super Admin Impersonation ("View as Tenant" — strictly read-only & audited)
superAdminRoutes.post('/tenants/:tenantId/impersonate', async (c) => {
  const db = c.get('db');
  const superAdmin = c.get('superAdmin')!;
  const tenantId = c.req.param('tenantId');

  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!tenant) {
    throw new AppError(404, 'TENANT_NOT_FOUND', 'Tenant tidak ditemukan.');
  }

  const [owner] = await db
    .select()
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.baseRole, 'owner')))
    .limit(1);

  if (!owner) {
    throw new AppError(404, 'OWNER_NOT_FOUND', 'Akun Owner untuk tenant ini tidak ditemukan.');
  }

  const accessToken = await signAccessToken({
    sub: owner.id,
    tenantId: tenant.id,
    baseRole: 'owner',
    isImpersonating: true,
    impersonatedByAdminId: superAdmin.adminId,
  });

  await db.insert(auditLogs).values({
    tenantId: tenant.id,
    actorRole: 'superadmin',
    action: 'superadmin_impersonate',
    entityType: 'tenant',
    entityId: tenant.id,
    summary: `Super Admin (${superAdmin.email}) membuka mode View as Tenant (Read-Only) untuk ${tenant.name}.`,
    metadataJson: { adminId: superAdmin.adminId, targetOwnerId: owner.id },
  });

  const tenantBranches = await db
    .select({ id: branches.id, name: branches.name })
    .from(branches)
    .where(and(eq(branches.tenantId, tenant.id), eq(branches.isDeleted, false)));

  return c.json({
    accessToken,
    readOnly: true,
    tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
    owner: { id: owner.id, name: owner.name, email: owner.email },
    defaultBranchId: tenantBranches[0]?.id ?? null,
  });
});

// 5. Super Admin fallback: Reset Owner Password
superAdminRoutes.post('/tenants/:tenantId/reset-owner-password', async (c) => {
  const db = c.get('db');
  const superAdmin = c.get('superAdmin')!;
  const tenantId = c.req.param('tenantId');

  const [owner] = await db
    .select()
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.baseRole, 'owner')))
    .limit(1);

  if (!owner) {
    throw new AppError(404, 'OWNER_NOT_FOUND', 'Owner tenant tidak ditemukan.');
  }

  const temporaryPassword = `BS-${generateOpaqueToken(5).toUpperCase()}`;
  const passwordHash = await hashPassword(temporaryPassword);
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ passwordHash, updatedAt: now })
      .where(eq(users.id, owner.id));

    await tx
      .update(refreshTokens)
      .set({ revokedAt: now })
      .where(and(eq(refreshTokens.userId, owner.id), isNull(refreshTokens.revokedAt)));

    await tx.insert(auditLogs).values({
      tenantId,
      actorRole: 'superadmin',
      action: 'superadmin_reset_owner_password',
      entityType: 'user',
      entityId: owner.id,
      summary: `Super Admin (${superAdmin.email}) mereset password Owner ${owner.email}.`,
    });
  });

  return c.json({
    ok: true,
    ownerEmail: owner.email,
    temporaryPassword,
  });
});

// 6. List subscription invoices
superAdminRoutes.get('/invoices', async (c) => {
  const db = c.get('db');
  const statusFilter = c.req.query('status') ?? '';

  const rows = await db
    .select({
      id: subscriptionInvoices.id,
      invoiceNumber: subscriptionInvoices.invoiceNumber,
      tenantId: subscriptionInvoices.tenantId,
      tenantName: tenants.name,
      ownerName: tenants.ownerName,
      ownerEmail: tenants.ownerEmail,
      ownerPhone: tenants.ownerPhone,
      planCode: plans.code,
      planName: plans.name,
      invoiceType: subscriptionInvoices.invoiceType,
      billingCycle: subscriptionInvoices.billingCycle,
      addonBranchesCount: subscriptionInvoices.addonBranchesCount,
      amount: subscriptionInvoices.amount,
      status: subscriptionInvoices.status,
      waSentAt: subscriptionInvoices.waSentAt,
      verifiedAt: subscriptionInvoices.verifiedAt,
      rejectionReason: subscriptionInvoices.rejectionReason,
      notes: subscriptionInvoices.notes,
      createdAt: subscriptionInvoices.createdAt,
    })
    .from(subscriptionInvoices)
    .innerJoin(tenants, eq(tenants.id, subscriptionInvoices.tenantId))
    .innerJoin(plans, eq(plans.id, subscriptionInvoices.planId))
    .orderBy(desc(subscriptionInvoices.createdAt));

  const filtered = statusFilter ? rows.filter((r) => r.status === statusFilter) : rows;
  return c.json({ invoices: filtered });
});

// 7. Approve manual invoice & activate/extend subscription
superAdminRoutes.post('/invoices/:invoiceId/approve', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = approveInvoiceSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Input approval tidak valid.');
  }

  const db = c.get('db');
  const superAdmin = c.get('superAdmin')!;
  const invoiceId = c.req.param('invoiceId');

  const [invRow] = await db
    .select({
      invoice: subscriptionInvoices,
      plan: plans,
      subscription: subscriptions,
    })
    .from(subscriptionInvoices)
    .innerJoin(plans, eq(plans.id, subscriptionInvoices.planId))
    .innerJoin(subscriptions, eq(subscriptions.tenantId, subscriptionInvoices.tenantId))
    .where(eq(subscriptionInvoices.id, invoiceId))
    .limit(1);

  if (!invRow) {
    throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice tidak ditemukan.');
  }

  if (invRow.invoice.status !== 'pending') {
    throw new AppError(
      400,
      'INVOICE_ALREADY_PROCESSED',
      `Invoice ini sudah berstatus ${invRow.invoice.status}.`,
    );
  }

  const now = new Date();
  const durationDays = invRow.invoice.billingCycle === 'yearly' ? 365 : 30;
  const currentEnd = invRow.subscription.currentPeriodEnd;
  const baseStart =
    invRow.subscription.status === 'active' && currentEnd && currentEnd > now ? currentEnd : now;
  const newPeriodEnd = new Date(baseStart.getTime() + durationDays * 24 * 60 * 60 * 1000);

  const effectiveMaxBranches =
    invRow.plan.limitsJson.max_branches === -1
      ? -1
      : invRow.plan.limitsJson.max_branches + invRow.invoice.addonBranchesCount;

  const reconciliation = await db.transaction(async (tx) => {
    await tx
      .update(subscriptionInvoices)
      .set({
        status: 'paid',
        verifiedByAdminId: superAdmin.adminId,
        verifiedAt: now,
        notes: parsed.data.notes ?? invRow.invoice.notes,
        updatedAt: now,
      })
      .where(eq(subscriptionInvoices.id, invoiceId));

    await tx
      .update(subscriptions)
      .set({
        planId: invRow.plan.id,
        status: 'active',
        billingCycle: invRow.invoice.billingCycle,
        addonBranchesCount: invRow.invoice.addonBranchesCount,
        currentPeriodStart: now,
        currentPeriodEnd: newPeriodEnd,
        suspendedAt: null,
        updatedAt: now,
      })
      .where(eq(subscriptions.tenantId, invRow.invoice.tenantId));

    const branchChanges = await reconcileBranchPlanQuota(
      tx,
      invRow.invoice.tenantId,
      effectiveMaxBranches,
    );

    await tx.insert(auditLogs).values({
      tenantId: invRow.invoice.tenantId,
      actorRole: 'superadmin',
      action: 'billing_invoice_approved',
      entityType: 'subscription_invoice',
      entityId: invoiceId,
      summary: `Invoice ${invRow.invoice.invoiceNumber} disetujui Super Admin (${superAdmin.email}). Paket ${invRow.plan.name} aktif hingga ${newPeriodEnd.toISOString().slice(0, 10)}.`,
      metadataJson: {
        adminId: superAdmin.adminId,
        amount: invRow.invoice.amount,
        archivedBranchIds: branchChanges.archivedIds,
        restoredBranchIds: branchChanges.restoredIds,
      },
    });

    return branchChanges;
  });

  return c.json({
    ok: true,
    invoiceId,
    status: 'paid',
    activeUntil: newPeriodEnd.toISOString(),
    reconciliation,
  });
});

// 8. Reject manual invoice
superAdminRoutes.post('/invoices/:invoiceId/reject', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = rejectInvoiceSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Alasan penolakan minimal 3 karakter.');
  }

  const db = c.get('db');
  const superAdmin = c.get('superAdmin')!;
  const invoiceId = c.req.param('invoiceId');

  const [existing] = await db
    .select()
    .from(subscriptionInvoices)
    .where(eq(subscriptionInvoices.id, invoiceId))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice tidak ditemukan.');
  }

  if (existing.status !== 'pending') {
    throw new AppError(400, 'INVOICE_ALREADY_PROCESSED', 'Invoice sudah diproses sebelumnya.');
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(subscriptionInvoices)
      .set({
        status: 'rejected',
        verifiedByAdminId: superAdmin.adminId,
        verifiedAt: now,
        rejectionReason: parsed.data.reason,
        updatedAt: now,
      })
      .where(eq(subscriptionInvoices.id, invoiceId));

    await tx.insert(auditLogs).values({
      tenantId: existing.tenantId,
      actorRole: 'superadmin',
      action: 'billing_invoice_rejected',
      entityType: 'subscription_invoice',
      entityId: invoiceId,
      summary: `Invoice ${existing.invoiceNumber} ditolak oleh Super Admin: ${parsed.data.reason}`,
    });
  });

  return c.json({ ok: true, status: 'rejected' });
});

// 9. Plans CRUD (List & Update dynamic limits/features/pricing)
superAdminRoutes.get('/plans', async (c) => {
  const db = c.get('db');
  const rows = await db.select().from(plans).orderBy(asc(plans.sortOrder));
  return c.json({
    plans: rows.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      description: p.description,
      priceMonthly: p.priceMonthly,
      priceYearly: p.priceYearly,
      addonBranchPriceMonthly: p.addonBranchPriceMonthly,
      limits: p.limitsJson,
      features: p.featuresJson,
      isActive: p.isActive,
      sortOrder: p.sortOrder,
    })),
  });
});

superAdminRoutes.patch('/plans/:planId', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = updatePlanSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Konfigurasi paket tidak valid.', {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  const db = c.get('db');
  const planId = c.req.param('planId');
  const input = parsed.data;

  const [existing] = await db.select().from(plans).where(eq(plans.id, planId)).limit(1);
  if (!existing) {
    throw new AppError(404, 'PLAN_NOT_FOUND', 'Paket tidak ditemukan.');
  }

  const mergedFeatures = input.features
    ? { ...existing.featuresJson, ...input.features }
    : existing.featuresJson;

  const [updated] = await db
    .update(plans)
    .set({
      name: input.name ?? existing.name,
      description: input.description ?? existing.description,
      priceMonthly: input.priceMonthly ?? existing.priceMonthly,
      priceYearly: input.priceYearly ?? existing.priceYearly,
      addonBranchPriceMonthly:
        input.addonBranchPriceMonthly ?? existing.addonBranchPriceMonthly,
      limitsJson: input.limits ?? existing.limitsJson,
      featuresJson: mergedFeatures,
      updatedAt: new Date(),
    })
    .where(eq(plans.id, planId))
    .returning();

  return c.json({
    plan: {
      id: updated.id,
      code: updated.code,
      name: updated.name,
      description: updated.description,
      priceMonthly: updated.priceMonthly,
      priceYearly: updated.priceYearly,
      addonBranchPriceMonthly: updated.addonBranchPriceMonthly,
      limits: updated.limitsJson,
      features: updated.featuresJson,
    },
  });
});

// 10. Platform Billing Settings (Admin WA, Bank Accounts, Trial & Grace days)
superAdminRoutes.get('/settings', async (c) => {
  const db = c.get('db');
  const billingConfig = await getPlatformBillingConfig(db);
  return c.json({ billingConfig });
});

superAdminRoutes.patch('/settings/billing', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = updatePlatformBillingSettingsSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Pengaturan billing tidak valid.', {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  const normalizedWa = normalizePhone(parsed.data.adminWhatsapp);
  if (!normalizedWa) {
    throw new AppError(400, 'INVALID_PHONE', 'Nomor WhatsApp admin tidak valid.');
  }

  const db = c.get('db');
  const nextValue = {
    adminWhatsapp: normalizedWa,
    bankAccounts: parsed.data.bankAccounts,
    trialDays: parsed.data.trialDays,
    gracePeriodDays: parsed.data.gracePeriodDays,
  };

  await db
    .insert(platformSettings)
    .values({
      key: 'billing_config',
      valueJson: nextValue,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: platformSettings.key,
      set: { valueJson: nextValue, updatedAt: new Date() },
    });

  return c.json({ billingConfig: nextValue });
});
