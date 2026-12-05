import {
  buildInvoiceConfirmationWhatsAppUrl,
  createInvoiceSchema,
  resolveDowngradeBranchesSchema,
} from '@barbersuite/shared';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  auditLogs,
  branches,
  plans,
  subscriptionInvoices,
  tenants,
} from '../../db/schema/index.js';
import { AppError } from '../../lib/errors.js';
import type { AppEnvHono } from '../../middlewares/context.js';
import {
  authMiddleware,
  rbacMiddleware,
  subscriptionGuardMiddleware,
  tenantContextMiddleware,
} from '../../middlewares/guards.js';
import {
  calculateInvoiceAmount,
  generateInvoiceNumber,
  getPlatformBillingConfig,
} from './service.js';

export const billingRoutes = new Hono<AppEnvHono>();

// Owner can access billing even when suspended (subscriptionGuardMiddleware explicitly allows /api/v1/billing/*)
billingRoutes.use('*', authMiddleware, tenantContextMiddleware, subscriptionGuardMiddleware);

// 1. Billing overview for Owner: current subscription, available plans, bank info, invoices, branch quota usage
billingRoutes.get('/overview', rbacMiddleware('billing.manage'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;

  const [tenantRow] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, tenantCtx.tenantId))
    .limit(1);

  const allPlans = await db
    .select()
    .from(plans)
    .where(eq(plans.isActive, true))
    .orderBy(asc(plans.sortOrder));

  const invoices = await db
    .select({
      id: subscriptionInvoices.id,
      invoiceNumber: subscriptionInvoices.invoiceNumber,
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
      planCode: plans.code,
      planName: plans.name,
    })
    .from(subscriptionInvoices)
    .innerJoin(plans, eq(plans.id, subscriptionInvoices.planId))
    .where(eq(subscriptionInvoices.tenantId, tenantCtx.tenantId))
    .orderBy(desc(subscriptionInvoices.createdAt))
    .limit(30);

  const tenantBranches = await db
    .select({
      id: branches.id,
      name: branches.name,
      code: branches.code,
      isArchivedByPlan: branches.isArchivedByPlan,
    })
    .from(branches)
    .where(and(eq(branches.tenantId, tenantCtx.tenantId), eq(branches.isDeleted, false)))
    .orderBy(asc(branches.createdAt));

  const billingConfig = await getPlatformBillingConfig(db);

  const invoicesWithWa = invoices.map((inv) => ({
    ...inv,
    whatsappUrl: buildInvoiceConfirmationWhatsAppUrl({
      adminWhatsapp: billingConfig.adminWhatsapp,
      brandName: tenantCtx.name,
      ownerEmail: tenantRow?.ownerEmail ?? '',
      invoiceNumber: inv.invoiceNumber,
      planName: inv.planName,
      billingCycle: inv.billingCycle as 'monthly' | 'yearly',
      addonBranchesCount: inv.addonBranchesCount,
      amount: inv.amount,
    }),
  }));

  return c.json({
    subscription: tenantCtx.subscription,
    billingConfig,
    plans: allPlans.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      description: p.description,
      priceMonthly: p.priceMonthly,
      priceYearly: p.priceYearly,
      addonBranchPriceMonthly: p.addonBranchPriceMonthly,
      limits: p.limitsJson,
      features: p.featuresJson,
    })),
    branches: tenantBranches,
    invoices: invoicesWithWa,
  });
});

// 2. Create manual invoice + generate pre-filled WhatsApp Admin confirmation link
billingRoutes.post('/invoices', rbacMiddleware('billing.manage'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createInvoiceSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data pembuatan invoice tidak valid.', {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const input = parsed.data;

  const [targetPlan] = await db
    .select()
    .from(plans)
    .where(and(eq(plans.code, input.planCode), eq(plans.isActive, true)))
    .limit(1);

  if (!targetPlan) {
    throw new AppError(404, 'PLAN_NOT_FOUND', 'Paket yang dipilih tidak tersedia.');
  }

  if (input.addonBranchesCount > 0 && targetPlan.addonBranchPriceMonthly <= 0) {
    throw new AppError(
      400,
      'ADDON_NOT_SUPPORTED',
      `Add-on cabang tambahan hanya tersedia untuk paket yang mendukung add-on (seperti Bisnis).`,
    );
  }

  const [tenantRow] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, tenantCtx.tenantId))
    .limit(1);

  const billingConfig = await getPlatformBillingConfig(db);
  const amount = calculateInvoiceAmount(targetPlan, input.billingCycle, input.addonBranchesCount);

  let invoiceType: 'new' | 'renewal' | 'upgrade' | 'addon_branch' = 'renewal';
  if (tenantCtx.subscription.status === 'trial') {
    invoiceType = 'new';
  } else if (targetPlan.code !== tenantCtx.subscription.planCode) {
    invoiceType = 'upgrade';
  } else if (input.addonBranchesCount > tenantCtx.subscription.addonBranchesCount) {
    invoiceType = 'addon_branch';
  }

  const invoiceNumber = generateInvoiceNumber();

  const [invoice] = await db
    .insert(subscriptionInvoices)
    .values({
      invoiceNumber,
      tenantId: tenantCtx.tenantId,
      planId: targetPlan.id,
      invoiceType,
      billingCycle: input.billingCycle,
      addonBranchesCount: input.addonBranchesCount,
      amount,
      status: 'pending',
      notes: input.notes ?? null,
    })
    .returning();

  await db.insert(auditLogs).values({
    tenantId: tenantCtx.tenantId,
    actorUserId: authUser.userId,
    actorRole: authUser.baseRole,
    action: 'billing_invoice_created',
    entityType: 'subscription_invoice',
    entityId: invoice.id,
    summary: `Invoice ${invoice.invoiceNumber} dibuat untuk paket ${targetPlan.name} (${input.billingCycle}) sebesar Rp ${amount.toLocaleString('id-ID')}.`,
  });

  const whatsappUrl = buildInvoiceConfirmationWhatsAppUrl({
    adminWhatsapp: billingConfig.adminWhatsapp,
    brandName: tenantCtx.name,
    ownerEmail: tenantRow?.ownerEmail ?? '',
    invoiceNumber: invoice.invoiceNumber,
    planName: targetPlan.name,
    billingCycle: input.billingCycle,
    addonBranchesCount: input.addonBranchesCount,
    amount: invoice.amount,
  });

  return c.json(
    {
      invoice: {
        ...invoice,
        planCode: targetPlan.code,
        planName: targetPlan.name,
        whatsappUrl,
      },
      billingConfig,
    },
    201,
  );
});

// 3. Mark invoice as WhatsApp confirmation clicked
billingRoutes.post('/invoices/:invoiceId/mark-wa-sent', rbacMiddleware('billing.manage'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const invoiceId = c.req.param('invoiceId');

  const [updated] = await db
    .update(subscriptionInvoices)
    .set({ waSentAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(subscriptionInvoices.id, invoiceId),
        eq(subscriptionInvoices.tenantId, tenantCtx.tenantId),
      ),
    )
    .returning();

  if (!updated) {
    throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice tidak ditemukan.');
  }

  return c.json({ ok: true, waSentAt: updated.waSentAt });
});

// 4. Owner selects which branches remain active after downgrade soft-lock
billingRoutes.post('/resolve-downgrade', rbacMiddleware('billing.manage'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = resolveDowngradeBranchesSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Pilih cabang aktif yang valid.');
  }

  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const maxBranches = tenantCtx.subscription.effectiveLimits.max_branches;

  if (maxBranches !== -1 && parsed.data.activeBranchIds.length > maxBranches) {
    throw new AppError(
      400,
      'EXCEEDS_PLAN_LIMIT',
      `Paket ${tenantCtx.subscription.planName} hanya mengizinkan maksimal ${maxBranches} cabang aktif.`,
    );
  }

  const allTenantBranches = await db
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.tenantId, tenantCtx.tenantId), eq(branches.isDeleted, false)));

  const validIds = new Set(allTenantBranches.map((b) => b.id));
  const selectedIds = parsed.data.activeBranchIds.filter((id) => validIds.has(id));

  if (selectedIds.length === 0) {
    throw new AppError(400, 'INVALID_BRANCHES', 'Cabang yang dipilih tidak ditemukan.');
  }

  const archivedIds = allTenantBranches
    .map((b) => b.id)
    .filter((id) => !selectedIds.includes(id));

  await db.transaction(async (tx) => {
    await tx
      .update(branches)
      .set({ isArchivedByPlan: false, updatedAt: new Date() })
      .where(and(eq(branches.tenantId, tenantCtx.tenantId), inArray(branches.id, selectedIds)));

    if (archivedIds.length > 0) {
      await tx
        .update(branches)
        .set({ isArchivedByPlan: true, updatedAt: new Date() })
        .where(and(eq(branches.tenantId, tenantCtx.tenantId), inArray(branches.id, archivedIds)));
    }
  });

  return c.json({ ok: true, activeBranchIds: selectedIds, archivedBranchIds: archivedIds });
});
