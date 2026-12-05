import {
  buildWhatsAppUrl,
  bulkImportCustomersSchema,
  createCustomerSchema,
  normalizePhone,
  redeemCustomerStampsSchema,
  updateCustomerSchema,
} from '@barbersuite/shared';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  DEFAULT_LOYALTY_SETTINGS,
  type TenantLoyaltySettings,
  auditLogs,
  customerBranchStamps,
  customers,
  tenants,
  transactionItems,
  transactions,
} from '../../db/schema/index.js';
import { AppError } from '../../lib/errors.js';
import type { AppEnvHono } from '../../middlewares/context.js';
import {
  authMiddleware,
  rbacMiddleware,
  subscriptionGuardMiddleware,
  tenantContextMiddleware,
} from '../../middlewares/guards.js';

export const customersRoutes = new Hono<AppEnvHono>();

customersRoutes.use('*', authMiddleware, tenantContextMiddleware, subscriptionGuardMiddleware);

const loyaltySettingsSchema = z.object({
  enabled: z.boolean(),
  targetStamps: z.number().int().min(1).max(30),
  rewardType: z.enum(['discount_percent', 'discount_amount']),
  rewardValue: z.number().int().min(0),
  minTransaction: z.number().int().min(0),
  followupTemplate: z.string().trim().max(500).optional(),
});

const adjustStampsSchema = z.object({
  delta: z.number().int().min(-20).max(20),
  branchId: z.string().uuid().optional().nullable(),
});

function resolveLoyaltySettings(
  branding: { loyalty?: Partial<TenantLoyaltySettings> } | null | undefined,
): TenantLoyaltySettings {
  const raw = branding?.loyalty ?? {};
  return {
    enabled: raw.enabled ?? DEFAULT_LOYALTY_SETTINGS.enabled,
    targetStamps: raw.targetStamps ?? DEFAULT_LOYALTY_SETTINGS.targetStamps,
    rewardType: raw.rewardType ?? DEFAULT_LOYALTY_SETTINGS.rewardType,
    rewardValue: raw.rewardValue ?? DEFAULT_LOYALTY_SETTINGS.rewardValue,
    minTransaction: raw.minTransaction ?? DEFAULT_LOYALTY_SETTINGS.minTransaction,
    followupTemplate: raw.followupTemplate || DEFAULT_LOYALTY_SETTINGS.followupTemplate,
  };
}

// 0a. Get tenant loyalty stamp settings
customersRoutes.get('/loyalty-settings', rbacMiddleware('customers.read'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const [tenant] = await db
    .select({ receiptBrandingJson: tenants.receiptBrandingJson })
    .from(tenants)
    .where(eq(tenants.id, tenantCtx.tenantId))
    .limit(1);

  return c.json({
    loyaltySettings: resolveLoyaltySettings(tenant?.receiptBrandingJson),
  });
});

// 0b. Update tenant loyalty stamp settings (Owner / Branch Manager)
customersRoutes.put('/loyalty-settings', rbacMiddleware('branches.write'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = loyaltySettingsSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Pengaturan stamp loyalitas tidak valid.', {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;

  const [tenant] = await db
    .select({ receiptBrandingJson: tenants.receiptBrandingJson })
    .from(tenants)
    .where(eq(tenants.id, tenantCtx.tenantId))
    .limit(1);

  const currentBranding = tenant?.receiptBrandingJson ?? {};
  const nextLoyalty: TenantLoyaltySettings = {
    enabled: parsed.data.enabled,
    targetStamps: parsed.data.targetStamps,
    rewardType: parsed.data.rewardType,
    rewardValue:
      parsed.data.rewardType === 'discount_percent'
        ? Math.min(100, Math.max(1, parsed.data.rewardValue))
        : Math.max(0, parsed.data.rewardValue),
    minTransaction: Math.max(0, parsed.data.minTransaction),
    followupTemplate:
      parsed.data.followupTemplate ||
      currentBranding.loyalty?.followupTemplate ||
      DEFAULT_LOYALTY_SETTINGS.followupTemplate,
  };

  await db
    .update(tenants)
    .set({
      receiptBrandingJson: {
        ...currentBranding,
        loyalty: nextLoyalty,
      },
      updatedAt: new Date(),
    })
    .where(eq(tenants.id, tenantCtx.tenantId));

  await db.insert(auditLogs).values({
    tenantId: tenantCtx.tenantId,
    actorUserId: authUser.userId,
    actorRole: authUser.baseRole,
    action: 'loyalty_settings_update',
    entityType: 'tenant',
    entityId: tenantCtx.tenantId,
    summary: `Pengaturan Stamp Loyalitas ${nextLoyalty.enabled ? 'diaktifkan' : 'dinonaktifkan'} (target ${nextLoyalty.targetStamps} poin).`,
  });

  return c.json({ loyaltySettings: nextLoyalty });
});

// 1. List customers + search + inactive >30 days filter + manual WhatsApp follow-up URL
customersRoutes.get('/', rbacMiddleware('customers.read'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const search = (c.req.query('q') ?? '').trim().toLowerCase();
  const inactiveDays = Number.parseInt(c.req.query('inactiveDays') ?? '0', 10) || 0;
  const branchId = c.req.query('branchId') ?? c.req.header('X-Branch-Id') ?? null;

  const conditions = [eq(customers.tenantId, tenantCtx.tenantId), eq(customers.isDeleted, false)];

  // On Basic plan (shared_customers = false), scope customers to originBranchId when branchId provided
  if (!tenantCtx.subscription.features.shared_customers && branchId) {
    conditions.push(eq(customers.originBranchId, branchId));
  }

  const [rows, tenantRows] = await Promise.all([
    db
      .select()
      .from(customers)
      .where(and(...conditions))
      .orderBy(desc(customers.updatedAt)),
    db
      .select({ receiptBrandingJson: tenants.receiptBrandingJson })
      .from(tenants)
      .where(eq(tenants.id, tenantCtx.tenantId))
      .limit(1),
  ]);

  const loyaltySettings = resolveLoyaltySettings(tenantRows[0]?.receiptBrandingJson);
  const cutoffMs = inactiveDays > 0 ? Date.now() - inactiveDays * 24 * 60 * 60 * 1000 : null;

  const filtered = rows
    .filter((cust) => {
      if (search) {
        const matchName = cust.name.toLowerCase().includes(search);
        const matchPhone = (cust.phone ?? '').includes(search);
        if (!matchName && !matchPhone) return false;
      }
      if (cutoffMs !== null) {
        if (!cust.lastVisitAt) return false;
        if (cust.lastVisitAt.getTime() > cutoffMs) return false;
      }
      return true;
    })
    .map((cust) => {
      const followupMessage = `Halo Kak ${cust.name}, sudah lama nih belum mampir ke ${tenantCtx.name}! Yuk rapikan rambut lagi minggu ini, kami tunggu ya.`;
      return {
        ...cust,
        followupWhatsappUrl: cust.phone ? buildWhatsAppUrl(cust.phone, followupMessage) : null,
      };
    });

  return c.json({
    customers: filtered,
    sharedAcrossBranches: tenantCtx.subscription.features.shared_customers,
    loyaltySettings,
  });
});

// 1b. Get single customer detail + favorite service + transaction history + loyalty settings
customersRoutes.get('/:customerId', rbacMiddleware('customers.read'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const customerId = c.req.param('customerId');

  const [cust] = await db
    .select()
    .from(customers)
    .where(
      and(
        eq(customers.id, customerId),
        eq(customers.tenantId, tenantCtx.tenantId),
        eq(customers.isDeleted, false),
      ),
    )
    .limit(1);

  if (!cust) {
    throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Pelanggan tidak ditemukan.');
  }

  const [trxRows, tenantRows] = await Promise.all([
    db
      .select()
      .from(transactions)
      .where(
        and(eq(transactions.tenantId, tenantCtx.tenantId), eq(transactions.customerId, cust.id)),
      )
      .orderBy(desc(transactions.createdAt))
      .limit(50),
    db
      .select({ receiptBrandingJson: tenants.receiptBrandingJson })
      .from(tenants)
      .where(eq(tenants.id, tenantCtx.tenantId))
      .limit(1),
  ]);

  const trxIds = trxRows.map((t) => t.id);
  const itemRows =
    trxIds.length > 0
      ? await db
          .select()
          .from(transactionItems)
          .where(inArray(transactionItems.transactionId, trxIds))
      : [];

  const itemsByTrx = new Map<string, typeof itemRows>();
  const serviceCounts = new Map<string, number>();
  const completedTrxIds = new Set(trxRows.filter((t) => t.status === 'completed').map((t) => t.id));

  for (const item of itemRows) {
    const arr = itemsByTrx.get(item.transactionId) ?? [];
    arr.push(item);
    itemsByTrx.set(item.transactionId, arr);

    if (item.itemType === 'service' && completedTrxIds.has(item.transactionId)) {
      serviceCounts.set(item.itemName, (serviceCounts.get(item.itemName) ?? 0) + item.qty);
    }
  }

  let favoriteService: { serviceName: string; count: number } | null = null;
  for (const [serviceName, count] of serviceCounts.entries()) {
    if (!favoriteService || count > favoriteService.count) {
      favoriteService = { serviceName, count };
    }
  }

  return c.json({
    customer: cust,
    favoriteService,
    transactions: trxRows.map((t) => ({
      ...t,
      items: itemsByTrx.get(t.id) ?? [],
    })),
    loyaltySettings: resolveLoyaltySettings(tenantRows[0]?.receiptBrandingJson),
  });
});

// 2. Create customer
customersRoutes.post('/', rbacMiddleware('customers.write'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createCustomerSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data pelanggan belum valid.', {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const input = parsed.data;
  const normPhone = input.phone ? normalizePhone(input.phone) : null;

  if (normPhone) {
    const dup = await db
      .select({ id: customers.id })
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, tenantCtx.tenantId),
          eq(customers.phone, normPhone),
          eq(customers.isDeleted, false),
        ),
      )
      .limit(1);
    if (dup.length > 0) {
      throw new AppError(409, 'PHONE_EXISTS', 'Nomor HP pelanggan ini sudah terdaftar.');
    }
  }

  const [created] = await db
    .insert(customers)
    .values({
      tenantId: tenantCtx.tenantId,
      originBranchId: input.originBranchId ?? c.req.header('X-Branch-Id') ?? null,
      name: input.name,
      phone: normPhone,
      notes: input.notes ?? null,
    })
    .returning();

  return c.json({ customer: created }, 201);
});

// 3. Update customer
customersRoutes.patch('/:customerId', rbacMiddleware('customers.write'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = updateCustomerSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data update pelanggan tidak valid.');
  }

  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const customerId = c.req.param('customerId');
  const input = parsed.data;

  const [existing] = await db
    .select()
    .from(customers)
    .where(
      and(
        eq(customers.id, customerId),
        eq(customers.tenantId, tenantCtx.tenantId),
        eq(customers.isDeleted, false),
      ),
    )
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Pelanggan tidak ditemukan.');
  }

  const [updated] = await db
    .update(customers)
    .set({
      name: input.name ?? existing.name,
      phone:
        input.phone !== undefined
          ? input.phone
            ? normalizePhone(input.phone)
            : null
          : existing.phone,
      notes: input.notes !== undefined ? input.notes : existing.notes,
      updatedAt: new Date(),
    })
    .where(eq(customers.id, customerId))
    .returning();

  return c.json({ customer: updated });
});

// 4. Soft-delete customer
customersRoutes.delete('/:customerId', rbacMiddleware('customers.write'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const customerId = c.req.param('customerId');

  const [updated] = await db
    .update(customers)
    .set({ isDeleted: true, updatedAt: new Date() })
    .where(and(eq(customers.id, customerId), eq(customers.tenantId, tenantCtx.tenantId)))
    .returning();

  if (!updated) {
    throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Pelanggan tidak ditemukan.');
  }

  return c.json({ ok: true });
});

// 5. Bulk import customers (CSV/Excel parsed by frontend)
customersRoutes.post('/import', rbacMiddleware('customers.write'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = bulkImportCustomersSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Format data import pelanggan tidak valid.');
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const originBranchId = parsed.data.branchId ?? c.req.header('X-Branch-Id') ?? null;

  const existing = await db
    .select({ phone: customers.phone })
    .from(customers)
    .where(and(eq(customers.tenantId, tenantCtx.tenantId), eq(customers.isDeleted, false)));
  const phoneSet = new Set(existing.map((e) => e.phone).filter(Boolean));

  let imported = 0;
  let skippedDuplicates = 0;

  await db.transaction(async (tx) => {
    for (const item of parsed.data.customers) {
      const normPhone = item.phone ? normalizePhone(item.phone) : null;
      if (normPhone && phoneSet.has(normPhone)) {
        skippedDuplicates += 1;
        continue;
      }
      await tx.insert(customers).values({
        tenantId: tenantCtx.tenantId,
        originBranchId,
        name: item.name,
        phone: normPhone,
        notes: item.notes ?? null,
      });
      if (normPhone) phoneSet.add(normPhone);
      imported += 1;
    }

    await tx.insert(auditLogs).values({
      tenantId: tenantCtx.tenantId,
      branchId: originBranchId,
      actorUserId: authUser.userId,
      actorRole: authUser.baseRole,
      action: 'customer_import',
      entityType: 'customer',
      summary: `Import massal pelanggan: ${imported} berhasil, ${skippedDuplicates} duplikat dilewati.`,
    });
  });

  return c.json({ ok: true, imported, skippedDuplicates });
});

// 6. Manual Stamp Adjustment (Owner / Branch Manager — matches barber-suite-final +/- 1)
customersRoutes.post('/:customerId/adjust-stamps', rbacMiddleware('branches.write'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = adjustStampsSchema.safeParse(body);
  if (!parsed.success || parsed.data.delta === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Nilai penyesuaian stempel tidak valid.');
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const customerId = c.req.param('customerId');
  const delta = parsed.data.delta;
  const targetBranchId = parsed.data.branchId ?? c.req.header('X-Branch-Id') ?? null;

  const [cust] = await db
    .select()
    .from(customers)
    .where(
      and(
        eq(customers.id, customerId),
        eq(customers.tenantId, tenantCtx.tenantId),
        eq(customers.isDeleted, false),
      ),
    )
    .limit(1);

  if (!cust) {
    throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Pelanggan tidak ditemukan.');
  }

  const nextBalance = Math.max(0, cust.stampBalance + delta);
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx
      .update(customers)
      .set({ stampBalance: nextBalance, updatedAt: now })
      .where(eq(customers.id, cust.id));

    if (targetBranchId) {
      const [bStamp] = await tx
        .select()
        .from(customerBranchStamps)
        .where(
          and(
            eq(customerBranchStamps.customerId, cust.id),
            eq(customerBranchStamps.branchId, targetBranchId),
          ),
        )
        .limit(1);
      if (bStamp) {
        await tx
          .update(customerBranchStamps)
          .set({ stampBalance: Math.max(0, bStamp.stampBalance + delta), updatedAt: now })
          .where(eq(customerBranchStamps.id, bStamp.id));
      } else if (delta > 0) {
        await tx.insert(customerBranchStamps).values({
          tenantId: tenantCtx.tenantId,
          customerId: cust.id,
          branchId: targetBranchId,
          stampBalance: delta,
          totalRedeemedStamps: 0,
        });
      }
    }

    await tx.insert(auditLogs).values({
      tenantId: tenantCtx.tenantId,
      branchId: targetBranchId,
      actorUserId: authUser.userId,
      actorRole: authUser.baseRole,
      action: 'loyalty_stamp_adjust',
      entityType: 'customer',
      entityId: cust.id,
      summary: `Koreksi manual stempel ${cust.name}: ${delta > 0 ? `+${delta}` : delta} (saldo ${nextBalance}).`,
    });
  });

  return c.json({ ok: true, stampBalance: nextBalance });
});

// 7. Redeem Loyalty Stamps (global cross-branch on Enterprise, per-branch on Basic/Bisnis)
customersRoutes.post('/:customerId/redeem-stamps', rbacMiddleware('pos.operate'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = redeemCustomerStampsSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Jumlah stempel redeem tidak valid.');
  }

  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const customerId = c.req.param('customerId');
  const { stampsToRedeem, branchId } = parsed.data;
  const isCrossBranch = tenantCtx.subscription.features.cross_branch_loyalty;

  const [cust] = await db
    .select()
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.tenantId, tenantCtx.tenantId)))
    .limit(1);
  if (!cust) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Pelanggan tidak ditemukan.');

  if (isCrossBranch) {
    if (cust.stampBalance < stampsToRedeem) {
      throw new AppError(400, 'INSUFFICIENT_STAMPS', 'Saldo stempel pelanggan tidak mencukupi.');
    }
    const [updated] = await db
      .update(customers)
      .set({
        stampBalance: cust.stampBalance - stampsToRedeem,
        totalRedeemedStamps: cust.totalRedeemedStamps + stampsToRedeem,
        updatedAt: new Date(),
      })
      .where(eq(customers.id, cust.id))
      .returning();
    return c.json({ ok: true, scope: 'cross_branch', stampBalance: updated.stampBalance });
  }

  const targetBranchId = branchId ?? c.req.header('X-Branch-Id');
  if (!targetBranchId) {
    throw new AppError(400, 'BRANCH_ID_REQUIRED', 'Cabang aktif diperlukan untuk redeem stempel.');
  }

  const [bStamp] = await db
    .select()
    .from(customerBranchStamps)
    .where(
      and(
        eq(customerBranchStamps.customerId, cust.id),
        eq(customerBranchStamps.branchId, targetBranchId),
      ),
    )
    .limit(1);

  if (!bStamp && cust.originBranchId === targetBranchId && cust.stampBalance >= stampsToRedeem) {
    const [updatedCust] = await db
      .update(customers)
      .set({
        stampBalance: cust.stampBalance - stampsToRedeem,
        totalRedeemedStamps: cust.totalRedeemedStamps + stampsToRedeem,
        updatedAt: new Date(),
      })
      .where(eq(customers.id, cust.id))
      .returning();
    return c.json({ ok: true, scope: 'branch', stampBalance: updatedCust.stampBalance });
  }

  if (!bStamp || bStamp.stampBalance < stampsToRedeem) {
    throw new AppError(
      400,
      'INSUFFICIENT_STAMPS',
      'Saldo stempel pelanggan di cabang ini tidak mencukupi (upgrade Enterprise untuk stempel lintas cabang).',
    );
  }

  const [updated] = await db
    .update(customerBranchStamps)
    .set({
      stampBalance: bStamp.stampBalance - stampsToRedeem,
      totalRedeemedStamps: bStamp.totalRedeemedStamps + stampsToRedeem,
      updatedAt: new Date(),
    })
    .where(eq(customerBranchStamps.id, bStamp.id))
    .returning();

  await db
    .update(customers)
    .set({
      stampBalance: Math.max(0, cust.stampBalance - stampsToRedeem),
      totalRedeemedStamps: cust.totalRedeemedStamps + stampsToRedeem,
      updatedAt: new Date(),
    })
    .where(eq(customers.id, cust.id));

  return c.json({ ok: true, scope: 'branch', stampBalance: updated.stampBalance });
});
