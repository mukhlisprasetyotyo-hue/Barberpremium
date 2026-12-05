import crypto from 'node:crypto';
import {
  createBranchSchema,
  generateBranchCode,
  importBmsBackupSchema,
  normalizePhone,
  slugify,
  updateBranchSchema,
} from '@barbersuite/shared';
import { and, asc, count, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  auditLogs,
  barbers,
  branches,
  customers,
  services,
  userBranchRoles,
} from '../../db/schema/index.js';
import { AppError } from '../../lib/errors.js';
import type { AppEnvHono } from '../../middlewares/context.js';
import {
  authMiddleware,
  branchScopeMiddleware,
  featureGateMiddleware,
  quotaCheckMiddleware,
  rbacMiddleware,
  subscriptionGuardMiddleware,
  tenantContextMiddleware,
} from '../../middlewares/guards.js';

export const branchesRoutes = new Hono<AppEnvHono>();

branchesRoutes.use('*', authMiddleware, tenantContextMiddleware, subscriptionGuardMiddleware);

// 1. List branches accessible to user + quota summary
branchesRoutes.get('/', rbacMiddleware('branches.read'), async (c) => {
  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;

  let rows;
  if (authUser.baseRole === 'owner') {
    rows = await db
      .select()
      .from(branches)
      .where(and(eq(branches.tenantId, tenantCtx.tenantId), eq(branches.isDeleted, false)))
      .orderBy(asc(branches.createdAt));
  } else {
    const joined = await db
      .select({ branch: branches })
      .from(userBranchRoles)
      .innerJoin(branches, eq(branches.id, userBranchRoles.branchId))
      .where(
        and(
          eq(userBranchRoles.tenantId, tenantCtx.tenantId),
          eq(userBranchRoles.userId, authUser.userId),
          eq(branches.isDeleted, false),
        ),
      )
      .orderBy(asc(branches.createdAt));
    rows = joined.map((r) => r.branch);
  }

  const activeCount = rows.filter((b) => !b.isArchivedByPlan).length;
  return c.json({
    branches: rows,
    quota: {
      activeCount,
      maxBranches: tenantCtx.subscription.effectiveLimits.max_branches,
      addonBranchesCount: tenantCtx.subscription.addonBranchesCount,
    },
  });
});

// 2. Create new branch (Owner only + enforces branch quota)
branchesRoutes.post(
  '/',
  rbacMiddleware('branches.write'),
  quotaCheckMiddleware('branches'),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = createBranchSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Data cabang belum valid.', {
        issues: parsed.error.flatten().fieldErrors,
      });
    }

    const db = c.get('db');
    const authUser = c.get('authUser')!;
    const tenantCtx = c.get('tenantCtx')!;
    const input = parsed.data;

    const [{ total }] = await db
      .select({ total: count() })
      .from(branches)
      .where(eq(branches.tenantId, tenantCtx.tenantId));

    const code = input.code ?? generateBranchCode(input.name, Number(total) + 1);
    const baseSlug = slugify(`${tenantCtx.slug}-${input.name}`, 'cabang');
    let slug = baseSlug;
    for (let i = 0; i < 6; i++) {
      const candidate = i === 0 ? baseSlug : `${baseSlug}-${Math.floor(100 + Math.random() * 900)}`;
      const exists = await db
        .select({ id: branches.id })
        .from(branches)
        .where(eq(branches.slug, candidate))
        .limit(1);
      if (exists.length === 0) {
        slug = candidate;
        break;
      }
    }

    const [created] = await db
      .insert(branches)
      .values({
        tenantId: tenantCtx.tenantId,
        code,
        name: input.name,
        slug,
        address: input.address ?? null,
        phone: input.phone ? normalizePhone(input.phone) : null,
        receiptHeader: input.receiptHeader ?? input.name.toUpperCase(),
        receiptFooter: input.receiptFooter ?? 'Terima kasih telah berkunjung!',
        receiptLogoPath: input.receiptLogoPath ?? null,
        qrisImagePath: input.qrisImagePath ?? null,
        showQrisOnPos: input.showQrisOnPos ?? false,
        geofenceRadiusMeters: input.geofenceRadiusMeters ?? 100,
      })
      .returning();

    await db.insert(auditLogs).values({
      tenantId: tenantCtx.tenantId,
      branchId: created.id,
      actorUserId: authUser.userId,
      actorRole: authUser.baseRole,
      action: 'branch_created',
      entityType: 'branch',
      entityId: created.id,
      summary: `Cabang baru "${created.name}" (${created.code}) ditambahkan.`,
    });

    return c.json({ branch: created }, 201);
  },
);

// 3. Update branch (including Custom Branding Struk & QRIS Statis Cabang — available in all plans)
branchesRoutes.patch(
  '/:branchId',
  rbacMiddleware('branches.write'),
  branchScopeMiddleware('branchId'),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = updateBranchSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Data pembaruan cabang tidak valid.', {
        issues: parsed.error.flatten().fieldErrors,
      });
    }

    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;
    const branchId = c.req.param('branchId');
    const input = parsed.data;

    const [existing] = await db
      .select()
      .from(branches)
      .where(and(eq(branches.id, branchId), eq(branches.tenantId, tenantCtx.tenantId)))
      .limit(1);

    if (!existing) {
      throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');
    }

    const [updated] = await db
      .update(branches)
      .set({
        name: input.name ?? existing.name,
        code: input.code ?? existing.code,
        address: input.address !== undefined ? input.address : existing.address,
        phone:
          input.phone !== undefined
            ? input.phone
              ? normalizePhone(input.phone)
              : null
            : existing.phone,
        receiptHeader:
          input.receiptHeader !== undefined ? input.receiptHeader : existing.receiptHeader,
        receiptFooter:
          input.receiptFooter !== undefined ? input.receiptFooter : existing.receiptFooter,
        receiptLogoPath:
          input.receiptLogoPath !== undefined ? input.receiptLogoPath : existing.receiptLogoPath,
        qrisImagePath:
          input.qrisImagePath !== undefined ? input.qrisImagePath : existing.qrisImagePath,
        showQrisOnPos:
          input.showQrisOnPos !== undefined ? input.showQrisOnPos : existing.showQrisOnPos,
        geofenceRadiusMeters: input.geofenceRadiusMeters ?? existing.geofenceRadiusMeters,
        isActive: input.isActive !== undefined ? input.isActive : existing.isActive,
        updatedAt: new Date(),
      })
      .where(and(eq(branches.id, branchId), eq(branches.tenantId, tenantCtx.tenantId)))
      .returning();

    return c.json({ branch: updated });
  },
);

// 4. Import Migration Backup `.bms` from `barber-suite-final` into target branch (available in all plans)
branchesRoutes.post(
  '/:branchId/import-bms',
  rbacMiddleware('branches.write'),
  featureGateMiddleware('bms_import'),
  branchScopeMiddleware('branchId'),
  async (c) => {
    const rawBody = await c.req.json().catch(() => null);
    const parsed = importBmsBackupSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_BMS_FILE', 'Format file backup .bms tidak valid.', {
        issues: parsed.error.flatten().fieldErrors,
      });
    }

    // Optional SHA-256 checksum verification if meta.checksum is provided
    if (parsed.data.meta.checksum && rawBody && typeof rawBody === 'object' && 'data' in rawBody) {
      const computed = crypto
        .createHash('sha256')
        .update(JSON.stringify((rawBody as { data: unknown }).data))
        .digest('hex');
      if (computed !== parsed.data.meta.checksum) {
        throw new AppError(
          400,
          'BMS_CHECKSUM_MISMATCH',
          'Checksum SHA-256 file backup .bms tidak cocok (file rusak atau dimodifikasi).',
        );
      }
    }

    const db = c.get('db');
    const authUser = c.get('authUser')!;
    const tenantCtx = c.get('tenantCtx')!;
    const branchId = c.req.param('branchId');
    const bms = parsed.data.data;

    const summary = await db.transaction(async (tx) => {
      // Existing services (case-insensitive dedupe)
      const existingServices = await tx
        .select({ name: services.name })
        .from(services)
        .where(and(eq(services.tenantId, tenantCtx.tenantId), eq(services.isDeleted, false)));
      const svcNames = new Set(existingServices.map((s) => s.name.toLowerCase()));

      let importedServices = 0;
      let skippedDuplicates = 0;

      for (const s of bms.services) {
        if (s.is_deleted === 1) continue;
        const key = s.name.trim().toLowerCase();
        if (svcNames.has(key)) {
          skippedDuplicates += 1;
          continue;
        }
        await tx.insert(services).values({
          tenantId: tenantCtx.tenantId,
          name: s.name.trim(),
          defaultPrice: s.price,
          durationMinutes: s.duration_minutes ?? null,
          isActive: s.is_active !== 0,
        });
        svcNames.add(key);
        importedServices += 1;
      }

      // Existing barbers (respect barber plan quota)
      const existingBarbers = await tx
        .select({ name: barbers.name })
        .from(barbers)
        .where(and(eq(barbers.tenantId, tenantCtx.tenantId), eq(barbers.isDeleted, false)));
      const barberNames = new Set(existingBarbers.map((b) => b.name.toLowerCase()));
      const maxBarbers = tenantCtx.subscription.effectiveLimits.max_barbers;
      let currentBarberCount = existingBarbers.length;
      let importedBarbers = 0;
      let skippedByQuota = 0;

      for (const b of bms.barbers) {
        if (b.is_deleted === 1) continue;
        const key = b.name.trim().toLowerCase();
        if (barberNames.has(key)) {
          skippedDuplicates += 1;
          continue;
        }
        if (maxBarbers !== -1 && currentBarberCount >= maxBarbers) {
          skippedByQuota += 1;
          continue;
        }
        await tx.insert(barbers).values({
          tenantId: tenantCtx.tenantId,
          homeBranchId: branchId,
          name: b.name.trim(),
          phone: b.phone ? normalizePhone(b.phone) : null,
          commissionType: b.commission_type ?? 'percent',
          commissionValue: b.commission_value ?? 0,
          baseSalary: b.base_salary ?? 0,
          isActive: b.is_active !== 0,
        });
        barberNames.add(key);
        currentBarberCount += 1;
        importedBarbers += 1;
      }

      // Existing customers (dedupe by normalized phone)
      const existingCustomers = await tx
        .select({ phone: customers.phone, name: customers.name })
        .from(customers)
        .where(and(eq(customers.tenantId, tenantCtx.tenantId), eq(customers.isDeleted, false)));
      const phoneSet = new Set(existingCustomers.map((x) => x.phone).filter(Boolean));
      let importedCustomers = 0;

      for (const cust of bms.customers) {
        if (cust.is_deleted === 1) continue;
        const normPhone = cust.phone ? normalizePhone(cust.phone) : null;
        if (normPhone && phoneSet.has(normPhone)) {
          skippedDuplicates += 1;
          continue;
        }
        await tx.insert(customers).values({
          tenantId: tenantCtx.tenantId,
          originBranchId: branchId,
          name: cust.name.trim(),
          phone: normPhone,
          notes: cust.notes ?? null,
          stampBalance: cust.stamp_balance ?? 0,
          totalRedeemedStamps: cust.total_redeemed_stamps ?? 0,
        });
        if (normPhone) phoneSet.add(normPhone);
        importedCustomers += 1;
      }

      await tx.insert(auditLogs).values({
        tenantId: tenantCtx.tenantId,
        branchId,
        actorUserId: authUser.userId,
        actorRole: authUser.baseRole,
        action: 'bms_backup_imported',
        entityType: 'branch',
        entityId: branchId,
        summary: `Import migrasi .bms: ${importedServices} layanan, ${importedBarbers} barber, ${importedCustomers} pelanggan.`,
        metadataJson: {
          importedServices,
          importedBarbers,
          importedCustomers,
          skippedDuplicates,
          skippedByQuota,
        },
      });

      return {
        importedServices,
        importedBarbers,
        importedCustomers,
        skippedDuplicates,
        skippedByQuota,
      };
    });

    return c.json({ ok: true, summary });
  },
);
