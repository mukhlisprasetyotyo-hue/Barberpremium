import { createProductSchema, updateProductSchema } from '@barbersuite/shared';
import { and, asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { products } from '../../db/schema/index.js';
import { AppError } from '../../lib/errors.js';
import type { AppEnvHono } from '../../middlewares/context.js';
import {
  authMiddleware,
  rbacMiddleware,
  subscriptionGuardMiddleware,
  tenantContextMiddleware,
} from '../../middlewares/guards.js';

export const productsRoutes = new Hono<AppEnvHono>();

productsRoutes.use('*', authMiddleware, tenantContextMiddleware, subscriptionGuardMiddleware);

productsRoutes.get('/', rbacMiddleware('products.read'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;

  const rows = await db
    .select()
    .from(products)
    .where(and(eq(products.tenantId, tenantCtx.tenantId), eq(products.isDeleted, false)))
    .orderBy(asc(products.name));

  return c.json({ products: rows });
});

productsRoutes.post('/', rbacMiddleware('products.write'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createProductSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data produk belum valid.', {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const input = parsed.data;

  const [created] = await db
    .insert(products)
    .values({
      tenantId: tenantCtx.tenantId,
      sku: input.sku ?? null,
      name: input.name,
      category: input.category,
      unit: input.unit,
      sellPrice: input.sellPrice,
      costPrice: input.costPrice,
      commissionType: input.commissionType,
      commissionValue: input.commissionValue,
      isActive: input.isActive,
    })
    .returning();

  return c.json({ product: created }, 201);
});

productsRoutes.patch('/:productId', rbacMiddleware('products.write'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = updateProductSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data update produk tidak valid.');
  }

  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const productId = c.req.param('productId');

  const [existing] = await db
    .select()
    .from(products)
    .where(
      and(
        eq(products.id, productId),
        eq(products.tenantId, tenantCtx.tenantId),
        eq(products.isDeleted, false),
      ),
    )
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan.');
  }

  const input = parsed.data;
  const [updated] = await db
    .update(products)
    .set({
      sku: input.sku !== undefined ? input.sku : existing.sku,
      name: input.name ?? existing.name,
      category: input.category ?? existing.category,
      unit: input.unit ?? existing.unit,
      sellPrice: input.sellPrice ?? existing.sellPrice,
      costPrice: input.costPrice ?? existing.costPrice,
      commissionType: input.commissionType ?? existing.commissionType,
      commissionValue: input.commissionValue ?? existing.commissionValue,
      isActive: input.isActive !== undefined ? input.isActive : existing.isActive,
      updatedAt: new Date(),
    })
    .where(eq(products.id, productId))
    .returning();

  return c.json({ product: updated });
});

productsRoutes.delete('/:productId', rbacMiddleware('products.write'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const productId = c.req.param('productId');

  const [updated] = await db
    .update(products)
    .set({ isDeleted: true, isActive: false, updatedAt: new Date() })
    .where(and(eq(products.id, productId), eq(products.tenantId, tenantCtx.tenantId)))
    .returning();

  if (!updated) {
    throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan.');
  }

  return c.json({ ok: true });
});
