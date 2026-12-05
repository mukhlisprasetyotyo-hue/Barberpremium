import { createBarberSchema, normalizePhone, updateBarberSchema } from '@barbersuite/shared';
import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';
import { Hono } from 'hono';
import { barberBranchAssignments, barbers, branches } from '../../db/schema/index.js';
import { AppError } from '../../lib/errors.js';
import type { AppEnvHono } from '../../middlewares/context.js';
import {
  authMiddleware,
  quotaCheckMiddleware,
  rbacMiddleware,
  subscriptionGuardMiddleware,
  tenantContextMiddleware,
} from '../../middlewares/guards.js';

export const barbersRoutes = new Hono<AppEnvHono>();

barbersRoutes.use('*', authMiddleware, tenantContextMiddleware, subscriptionGuardMiddleware);

// 1. List barbers (optional ?branchId filter — includes active Enterprise Roaming barbers!)
barbersRoutes.get('/', rbacMiddleware('barbers.read'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const branchId = c.req.query('branchId');

  const conditions = [eq(barbers.tenantId, tenantCtx.tenantId), eq(barbers.isDeleted, false)];
  if (branchId) {
    conditions.push(eq(barbers.homeBranchId, branchId));
  }

  const rows = await db
    .select({
      barber: barbers,
      branchName: branches.name,
      branchCode: branches.code,
    })
    .from(barbers)
    .innerJoin(branches, eq(branches.id, barbers.homeBranchId))
    .where(and(...conditions))
    .orderBy(asc(barbers.name));

  const resultMap = new Map(
    rows.map((r) => [
      r.barber.id,
      {
        ...r.barber,
        branchName: r.branchName,
        branchCode: r.branchCode,
        isRoaming: false,
      },
    ]),
  );

  // Enterprise Barber Roaming: include barbers assigned to this branch today
  if (branchId && tenantCtx.subscription.features.barber_roaming) {
    const today = new Date().toISOString().slice(0, 10);
    const roamingAssignments = await db
      .select({ barberId: barberBranchAssignments.barberId })
      .from(barberBranchAssignments)
      .where(
        and(
          eq(barberBranchAssignments.tenantId, tenantCtx.tenantId),
          eq(barberBranchAssignments.branchId, branchId),
          lte(barberBranchAssignments.validFrom, today),
          gte(barberBranchAssignments.validTo, today),
        ),
      );

    const roamingIds = roamingAssignments
      .map((a) => a.barberId)
      .filter((id) => !resultMap.has(id));

    if (roamingIds.length > 0) {
      const roamingRows = await db
        .select({
          barber: barbers,
          branchName: branches.name,
          branchCode: branches.code,
        })
        .from(barbers)
        .innerJoin(branches, eq(branches.id, barbers.homeBranchId))
        .where(
          and(
            eq(barbers.tenantId, tenantCtx.tenantId),
            eq(barbers.isDeleted, false),
            inArray(barbers.id, roamingIds),
          ),
        );

      for (const r of roamingRows) {
        resultMap.set(r.barber.id, {
          ...r.barber,
          branchName: `${r.branchName} (Roaming)`,
          branchCode: r.branchCode,
          isRoaming: true,
        });
      }
    }
  }

  const finalList = Array.from(resultMap.values()).sort((a, b) => a.name.localeCompare(b.name));

  return c.json({
    barbers: finalList,
    quota: {
      activeCount: finalList.filter((r) => r.isActive && !r.isRoaming).length,
      maxBarbers: tenantCtx.subscription.effectiveLimits.max_barbers,
    },
  });
});

// 2. Create barber (enforces max_barbers quota)
barbersRoutes.post(
  '/',
  rbacMiddleware('barbers.write'),
  quotaCheckMiddleware('barbers'),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = createBarberSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Data barber belum valid.', {
        issues: parsed.error.flatten().fieldErrors,
      });
    }

    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;
    const input = parsed.data;

    const [branch] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(
        and(
          eq(branches.id, input.homeBranchId),
          eq(branches.tenantId, tenantCtx.tenantId),
          eq(branches.isDeleted, false),
        ),
      )
      .limit(1);

    if (!branch) {
      throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang asal barber tidak ditemukan.');
    }

    const [created] = await db
      .insert(barbers)
      .values({
        tenantId: tenantCtx.tenantId,
        homeBranchId: input.homeBranchId,
        name: input.name,
        phone: input.phone ? normalizePhone(input.phone) : null,
        commissionType: input.commissionType,
        commissionValue: input.commissionValue,
        baseSalary: input.baseSalary,
        isActive: input.isActive,
      })
      .returning();

    return c.json({ barber: created }, 201);
  },
);

// 3. Update barber
barbersRoutes.patch('/:barberId', rbacMiddleware('barbers.write'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = updateBarberSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data update barber tidak valid.');
  }

  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const barberId = c.req.param('barberId');
  const input = parsed.data;

  const [existing] = await db
    .select()
    .from(barbers)
    .where(
      and(
        eq(barbers.id, barberId),
        eq(barbers.tenantId, tenantCtx.tenantId),
        eq(barbers.isDeleted, false),
      ),
    )
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'BARBER_NOT_FOUND', 'Barber tidak ditemukan.');
  }

  const [updated] = await db
    .update(barbers)
    .set({
      homeBranchId: input.homeBranchId ?? existing.homeBranchId,
      name: input.name ?? existing.name,
      phone:
        input.phone !== undefined
          ? input.phone
            ? normalizePhone(input.phone)
            : null
          : existing.phone,
      commissionType: input.commissionType ?? existing.commissionType,
      commissionValue: input.commissionValue ?? existing.commissionValue,
      baseSalary: input.baseSalary ?? existing.baseSalary,
      isActive: input.isActive !== undefined ? input.isActive : existing.isActive,
      updatedAt: new Date(),
    })
    .where(eq(barbers.id, barberId))
    .returning();

  return c.json({ barber: updated });
});

// 4. Soft-delete barber
barbersRoutes.delete('/:barberId', rbacMiddleware('barbers.write'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const barberId = c.req.param('barberId');

  const [updated] = await db
    .update(barbers)
    .set({ isDeleted: true, isActive: false, updatedAt: new Date() })
    .where(and(eq(barbers.id, barberId), eq(barbers.tenantId, tenantCtx.tenantId)))
    .returning();

  if (!updated) {
    throw new AppError(404, 'BARBER_NOT_FOUND', 'Barber tidak ditemukan.');
  }

  return c.json({ ok: true });
});
