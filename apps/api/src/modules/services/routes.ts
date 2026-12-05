import {
  createServiceSchema,
  updateServiceSchema,
  upsertBranchServicePriceSchema,
} from '@barbersuite/shared';
import { and, asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { branchServicePrices, branches, services } from '../../db/schema/index.js';
import { AppError } from '../../lib/errors.js';
import type { AppEnvHono } from '../../middlewares/context.js';
import {
  authMiddleware,
  featureGateMiddleware,
  rbacMiddleware,
  subscriptionGuardMiddleware,
  tenantContextMiddleware,
} from '../../middlewares/guards.js';

export const servicesRoutes = new Hono<AppEnvHono>();

servicesRoutes.use('*', authMiddleware, tenantContextMiddleware, subscriptionGuardMiddleware);

// 1. List services (resolves effectivePrice for optional ?branchId=...)
servicesRoutes.get('/', rbacMiddleware('services.read'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const branchId = c.req.query('branchId') ?? c.req.header('X-Branch-Id') ?? null;

  const allServices = await db
    .select()
    .from(services)
    .where(and(eq(services.tenantId, tenantCtx.tenantId), eq(services.isDeleted, false)))
    .orderBy(asc(services.name));

  const allOverrides = await db
    .select()
    .from(branchServicePrices)
    .where(eq(branchServicePrices.tenantId, tenantCtx.tenantId));

  const overrideMap = new Map<string, Array<{ branchId: string; priceOverride: number; isActive: boolean }>>();
  for (const ov of allOverrides) {
    const arr = overrideMap.get(ov.serviceId) ?? [];
    arr.push({ branchId: ov.branchId, priceOverride: ov.priceOverride, isActive: ov.isActive });
    overrideMap.set(ov.serviceId, arr);
  }

  return c.json({
    services: allServices.map((s) => {
      const overrides = overrideMap.get(s.id) ?? [];
      const branchOverride = branchId ? overrides.find((o) => o.branchId === branchId) : undefined;
      return {
        ...s,
        effectivePrice: branchOverride ? branchOverride.priceOverride : s.defaultPrice,
        branchOverrides: overrides,
      };
    }),
  });
});

// 2. Create service
servicesRoutes.post('/', rbacMiddleware('services.write'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createServiceSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data layanan belum valid.', {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;

  const [created] = await db
    .insert(services)
    .values({
      tenantId: tenantCtx.tenantId,
      name: parsed.data.name,
      defaultPrice: parsed.data.defaultPrice,
      durationMinutes: parsed.data.durationMinutes ?? null,
      isActive: parsed.data.isActive,
    })
    .returning();

  return c.json({ service: created }, 201);
});

// 3. Update service
servicesRoutes.patch('/:serviceId', rbacMiddleware('services.write'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = updateServiceSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data update layanan tidak valid.');
  }

  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const serviceId = c.req.param('serviceId');

  const [existing] = await db
    .select()
    .from(services)
    .where(
      and(
        eq(services.id, serviceId),
        eq(services.tenantId, tenantCtx.tenantId),
        eq(services.isDeleted, false),
      ),
    )
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Layanan tidak ditemukan.');
  }

  const [updated] = await db
    .update(services)
    .set({
      name: parsed.data.name ?? existing.name,
      defaultPrice: parsed.data.defaultPrice ?? existing.defaultPrice,
      durationMinutes:
        parsed.data.durationMinutes !== undefined
          ? parsed.data.durationMinutes
          : existing.durationMinutes,
      isActive: parsed.data.isActive !== undefined ? parsed.data.isActive : existing.isActive,
      updatedAt: new Date(),
    })
    .where(eq(services.id, serviceId))
    .returning();

  return c.json({ service: updated });
});

// 4. Soft-delete service
servicesRoutes.delete('/:serviceId', rbacMiddleware('services.write'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const serviceId = c.req.param('serviceId');

  const [updated] = await db
    .update(services)
    .set({ isDeleted: true, isActive: false, updatedAt: new Date() })
    .where(and(eq(services.id, serviceId), eq(services.tenantId, tenantCtx.tenantId)))
    .returning();

  if (!updated) {
    throw new AppError(404, 'SERVICE_NOT_FOUND', 'Layanan tidak ditemukan.');
  }

  return c.json({ ok: true });
});

// 5. Upsert Branch Price Override (Bisnis & Enterprise only via featureGateMiddleware)
servicesRoutes.put(
  '/:serviceId/branch-price',
  rbacMiddleware('services.write'),
  featureGateMiddleware('branch_price_override'),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = upsertBranchServicePriceSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Data override harga cabang tidak valid.');
    }

    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;
    const serviceId = c.req.param('serviceId');
    const input = parsed.data;

    const [svc] = await db
      .select({ id: services.id })
      .from(services)
      .where(and(eq(services.id, serviceId), eq(services.tenantId, tenantCtx.tenantId)))
      .limit(1);
    if (!svc) {
      throw new AppError(404, 'SERVICE_NOT_FOUND', 'Layanan tidak ditemukan.');
    }

    const [branch] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(and(eq(branches.id, input.branchId), eq(branches.tenantId, tenantCtx.tenantId)))
      .limit(1);
    if (!branch) {
      throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');
    }

    const [override] = await db
      .insert(branchServicePrices)
      .values({
        tenantId: tenantCtx.tenantId,
        branchId: input.branchId,
        serviceId,
        priceOverride: input.priceOverride,
        isActive: input.isActive,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [branchServicePrices.branchId, branchServicePrices.serviceId],
        set: {
          priceOverride: input.priceOverride,
          isActive: input.isActive,
          updatedAt: new Date(),
        },
      })
      .returning();

    return c.json({ override });
  },
);
