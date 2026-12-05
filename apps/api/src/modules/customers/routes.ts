import {
  buildWhatsAppUrl,
  bulkImportCustomersSchema,
  createCustomerSchema,
  normalizePhone,
  redeemCustomerStampsSchema,
  updateCustomerSchema,
} from '@barbersuite/shared';
import { and, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { auditLogs, customerBranchStamps, customers } from '../../db/schema/index.js';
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

  const rows = await db
    .select()
    .from(customers)
    .where(and(...conditions))
    .orderBy(desc(customers.updatedAt));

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

// 6. Redeem Loyalty Stamps (global cross-branch on Enterprise, per-branch on Basic/Bisnis)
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

  return c.json({ ok: true, scope: 'branch', stampBalance: updated.stampBalance });
});
