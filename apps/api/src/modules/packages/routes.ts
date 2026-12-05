import { createPackageSchema, sellCustomerPackageSchema } from '@barbersuite/shared';
import { and, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  auditLogs,
  branches,
  customerPackages,
  customers,
  packages,
} from '../../db/schema/index.js';
import { AppError } from '../../lib/errors.js';
import type { AppEnvHono } from '../../middlewares/context.js';
import {
  authMiddleware,
  featureGateMiddleware,
  rbacMiddleware,
  subscriptionGuardMiddleware,
  tenantContextMiddleware,
} from '../../middlewares/guards.js';

export const packagesRoutes = new Hono<AppEnvHono>();

packagesRoutes.use(
  '*',
  authMiddleware,
  tenantContextMiddleware,
  subscriptionGuardMiddleware,
  featureGateMiddleware('packages_branch'),
);

// 1. List available bundling packages & active customer packages
packagesRoutes.get('/', async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const branchId = c.req.query('branchId');

  const allPackages = await db
    .select({ pkg: packages, branchName: branches.name })
    .from(packages)
    .leftJoin(branches, eq(branches.id, packages.branchId))
    .where(and(eq(packages.tenantId, tenantCtx.tenantId), eq(packages.isActive, true)))
    .orderBy(desc(packages.createdAt));

  const filteredPackages = branchId
    ? allPackages.filter((p) => p.pkg.branchId === null || p.pkg.branchId === branchId)
    : allPackages;

  const activeCustPkgs = await db
    .select({
      cp: customerPackages,
      customerName: customers.name,
      packageName: packages.name,
      branchName: branches.name,
    })
    .from(customerPackages)
    .innerJoin(customers, eq(customers.id, customerPackages.customerId))
    .innerJoin(packages, eq(packages.id, customerPackages.packageId))
    .leftJoin(branches, eq(branches.id, customerPackages.branchId))
    .where(eq(customerPackages.tenantId, tenantCtx.tenantId))
    .orderBy(desc(customerPackages.createdAt))
    .limit(100);

  return c.json({
    packages: filteredPackages.map((r) => ({
      ...r.pkg,
      branchName: r.branchName ?? 'Lintas Cabang (Enterprise)',
    })),
    customerPackages: activeCustPkgs.map((r) => ({
      ...r.cp,
      customerName: r.customerName,
      packageName: r.packageName,
      branchName: r.branchName ?? 'Lintas Cabang',
    })),
  });
});

// 2. Create bundling package (null branchId requires Enterprise cross_branch_packages)
packagesRoutes.post('/', rbacMiddleware('services.write'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createPackageSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data paket bundling tidak valid.');
  }

  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const input = parsed.data;

  if (!input.branchId && !tenantCtx.subscription.features.cross_branch_packages) {
    throw new AppError(
      403,
      'FEATURE_UPGRADE_REQUIRED',
      'Paket membership lintas cabang tersedia khusus paket Enterprise. Pilih cabang spesifik untuk paket Bisnis.',
    );
  }

  const [created] = await db
    .insert(packages)
    .values({
      tenantId: tenantCtx.tenantId,
      branchId: input.branchId ?? null,
      name: input.name,
      price: input.price,
      quotaVisits: input.quotaVisits,
      validityDays: input.validityDays,
      isActive: input.isActive,
    })
    .returning();

  return c.json({ package: created }, 201);
});

// 3. Sell package to customer
packagesRoutes.post('/sell', rbacMiddleware('pos.operate'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = sellCustomerPackageSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data penjualan paket tidak valid.');
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const input = parsed.data;

  const [pkg] = await db
    .select()
    .from(packages)
    .where(and(eq(packages.id, input.packageId), eq(packages.tenantId, tenantCtx.tenantId)))
    .limit(1);
  if (!pkg) throw new AppError(404, 'PACKAGE_NOT_FOUND', 'Paket tidak ditemukan.');

  const [cust] = await db
    .select()
    .from(customers)
    .where(and(eq(customers.id, input.customerId), eq(customers.tenantId, tenantCtx.tenantId)))
    .limit(1);
  if (!cust) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Pelanggan tidak ditemukan.');

  const expiresAt = new Date(Date.now() + pkg.validityDays * 24 * 60 * 60 * 1000);

  const [created] = await db.transaction(async (tx) => {
    const [cp] = await tx
      .insert(customerPackages)
      .values({
        tenantId: tenantCtx.tenantId,
        customerId: cust.id,
        packageId: pkg.id,
        branchId: pkg.branchId ?? null,
        remainingVisits: pkg.quotaVisits,
        expiresAt,
        status: 'active',
      })
      .returning();

    await tx.insert(auditLogs).values({
      tenantId: tenantCtx.tenantId,
      branchId: input.branchId,
      actorUserId: authUser.userId,
      actorRole: authUser.baseRole,
      action: 'package_sold',
      entityType: 'customer_package',
      entityId: cp.id,
      summary: `Paket "${pkg.name}" (${pkg.quotaVisits}x kunjungan) terjual ke ${cust.name} sebesar Rp ${pkg.price.toLocaleString('id-ID')}.`,
    });

    return [cp];
  });

  return c.json({ customerPackage: created }, 201);
});

// 4. Redeem 1 visit from customer's active package
packagesRoutes.post('/customer/:customerPackageId/redeem', rbacMiddleware('pos.operate'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const cpId = c.req.param('customerPackageId');
  const activeBranchId = c.req.header('X-Branch-Id') ?? c.req.query('branchId') ?? null;

  const [cp] = await db
    .select()
    .from(customerPackages)
    .where(
      and(eq(customerPackages.id, cpId), eq(customerPackages.tenantId, tenantCtx.tenantId)),
    )
    .limit(1);

  if (!cp) throw new AppError(404, 'CUSTOMER_PACKAGE_NOT_FOUND', 'Paket pelanggan tidak ditemukan.');
  if (cp.status !== 'active' || cp.remainingVisits <= 0) {
    throw new AppError(400, 'PACKAGE_EXHAUSTED', 'Kuota kunjungan paket sudah habis.');
  }
  if (cp.expiresAt < new Date()) {
    throw new AppError(400, 'PACKAGE_EXPIRED', 'Masa berlaku paket sudah berakhir.');
  }
  if (cp.branchId && activeBranchId && cp.branchId !== activeBranchId && !tenantCtx.subscription.features.cross_branch_packages) {
    throw new AppError(
      403,
      'BRANCH_PACKAGE_MISMATCH',
      'Paket ini hanya berlaku di cabang asal pembelian (upgrade ke Enterprise untuk lintas cabang).',
    );
  }

  const nextRemaining = cp.remainingVisits - 1;
  const nextStatus = nextRemaining === 0 ? 'exhausted' : 'active';

  const [updated] = await db
    .update(customerPackages)
    .set({ remainingVisits: nextRemaining, status: nextStatus })
    .where(eq(customerPackages.id, cp.id))
    .returning();

  return c.json({ customerPackage: updated });
});
