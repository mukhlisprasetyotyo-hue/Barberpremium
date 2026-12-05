import { opnameStockSchema, restockProductSchema } from '@barbersuite/shared';
import { and, asc, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  auditLogs,
  branchStocks,
  branches,
  products,
  stockMovements,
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

export const inventoryRoutes = new Hono<AppEnvHono>();

inventoryRoutes.use(
  '*',
  authMiddleware,
  tenantContextMiddleware,
  subscriptionGuardMiddleware,
  featureGateMiddleware('inventory_management'),
);

// 1. List products with branch stock levels & low-stock alerts
inventoryRoutes.get('/', rbacMiddleware('products.read'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const branchId = c.req.query('branchId') ?? c.req.header('X-Branch-Id');

  if (!branchId) {
    throw new AppError(400, 'BRANCH_ID_REQUIRED', 'branchId wajib disertakan.');
  }

  const allProducts = await db
    .select()
    .from(products)
    .where(and(eq(products.tenantId, tenantCtx.tenantId), eq(products.isDeleted, false)))
    .orderBy(asc(products.name));

  const stocks = await db
    .select()
    .from(branchStocks)
    .where(and(eq(branchStocks.tenantId, tenantCtx.tenantId), eq(branchStocks.branchId, branchId)));

  const stockMap = new Map(stocks.map((s) => [s.productId, s]));

  const items = allProducts.map((p) => {
    const st = stockMap.get(p.id);
    const qtyOnHand = st?.qtyOnHand ?? 0;
    const minStockAlert = st?.minStockAlert ?? 5;
    return {
      ...p,
      qtyOnHand,
      minStockAlert,
      isLowStock: p.trackStock && qtyOnHand <= minStockAlert,
    };
  });

  return c.json({
    branchId,
    items,
    lowStockCount: items.filter((i) => i.isLowStock).length,
  });
});

// 2. Restock product at branch
inventoryRoutes.post('/restock', rbacMiddleware('inventory.manage'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = restockProductSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data restock tidak valid.');
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const input = parsed.data;

  const [prod] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, input.productId), eq(products.tenantId, tenantCtx.tenantId)))
    .limit(1);
  if (!prod) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan.');

  const [branch] = await db
    .select({ id: branches.id, name: branches.name })
    .from(branches)
    .where(and(eq(branches.id, input.branchId), eq(branches.tenantId, tenantCtx.tenantId)))
    .limit(1);
  if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');

  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(branchStocks)
      .where(
        and(
          eq(branchStocks.tenantId, tenantCtx.tenantId),
          eq(branchStocks.branchId, input.branchId),
          eq(branchStocks.productId, input.productId),
        ),
      )
      .limit(1);

    const nextQty = (existing?.qtyOnHand ?? 0) + input.qtyAdded;
    const minAlert = input.minStockAlert ?? existing?.minStockAlert ?? 5;

    if (existing) {
      await tx
        .update(branchStocks)
        .set({ qtyOnHand: nextQty, minStockAlert: minAlert, updatedAt: new Date() })
        .where(eq(branchStocks.id, existing.id));
    } else {
      await tx.insert(branchStocks).values({
        tenantId: tenantCtx.tenantId,
        branchId: input.branchId,
        productId: input.productId,
        qtyOnHand: nextQty,
        minStockAlert: minAlert,
      });
    }

    if (!prod.trackStock) {
      await tx.update(products).set({ trackStock: true }).where(eq(products.id, prod.id));
    }

    await tx.insert(stockMovements).values({
      tenantId: tenantCtx.tenantId,
      branchId: input.branchId,
      productId: input.productId,
      movementType: 'in',
      qtyDelta: input.qtyAdded,
      qtyAfter: nextQty,
      note: input.note ?? 'Restock masuk',
      createdByUserId: authUser.userId,
    });

    return { qtyOnHand: nextQty, minStockAlert: minAlert };
  });

  return c.json({ ok: true, ...result });
});

// 3. Stock Opname (Physical Count Adjustment)
inventoryRoutes.post('/opname', rbacMiddleware('inventory.manage'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = opnameStockSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data stok opname tidak valid.');
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const input = parsed.data;

  const [prod] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, input.productId), eq(products.tenantId, tenantCtx.tenantId)))
    .limit(1);
  if (!prod) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan.');

  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(branchStocks)
      .where(
        and(
          eq(branchStocks.tenantId, tenantCtx.tenantId),
          eq(branchStocks.branchId, input.branchId),
          eq(branchStocks.productId, input.productId),
        ),
      )
      .limit(1);

    const prevQty = existing?.qtyOnHand ?? 0;
    const delta = input.actualQty - prevQty;
    const minAlert = input.minStockAlert ?? existing?.minStockAlert ?? 5;

    if (existing) {
      await tx
        .update(branchStocks)
        .set({ qtyOnHand: input.actualQty, minStockAlert: minAlert, updatedAt: new Date() })
        .where(eq(branchStocks.id, existing.id));
    } else {
      await tx.insert(branchStocks).values({
        tenantId: tenantCtx.tenantId,
        branchId: input.branchId,
        productId: input.productId,
        qtyOnHand: input.actualQty,
        minStockAlert: minAlert,
      });
    }

    await tx.insert(stockMovements).values({
      tenantId: tenantCtx.tenantId,
      branchId: input.branchId,
      productId: input.productId,
      movementType: 'opname_adjust',
      qtyDelta: delta,
      qtyAfter: input.actualQty,
      note: input.note ?? `Stok opname (sebelumnya ${prevQty})`,
      createdByUserId: authUser.userId,
    });

    await tx.insert(auditLogs).values({
      tenantId: tenantCtx.tenantId,
      branchId: input.branchId,
      actorUserId: authUser.userId,
      actorRole: authUser.baseRole,
      action: 'stock_opname',
      entityType: 'product',
      entityId: prod.id,
      summary: `Stok opname "${prod.name}": ${prevQty} → ${input.actualQty} (selisih ${delta >= 0 ? '+' : ''}${delta}).`,
    });

    return { prevQty, qtyOnHand: input.actualQty, delta };
  });

  return c.json({ ok: true, ...result });
});

// 4. Stock Movements Ledger (Kartu Stok)
inventoryRoutes.get('/movements', rbacMiddleware('products.read'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const branchId = c.req.query('branchId');

  const conditions = [eq(stockMovements.tenantId, tenantCtx.tenantId)];
  if (branchId) conditions.push(eq(stockMovements.branchId, branchId));

  const rows = await db
    .select({
      movement: stockMovements,
      productName: products.name,
      branchName: branches.name,
    })
    .from(stockMovements)
    .innerJoin(products, eq(products.id, stockMovements.productId))
    .leftJoin(branches, eq(branches.id, stockMovements.branchId))
    .where(and(...conditions))
    .orderBy(desc(stockMovements.createdAt))
    .limit(100);

  return c.json({
    movements: rows.map((r) => ({
      ...r.movement,
      productName: r.productName,
      branchName: r.branchName,
    })),
  });
});
