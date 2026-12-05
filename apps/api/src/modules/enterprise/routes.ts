import {
  createBarberRoamingSchema,
  createCustomRoleSchema,
  createStockTransferSchema,
  updateBranchCustomDomainSchema,
  upsertServiceConsumableSchema,
} from '@barbersuite/shared';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  auditLogs,
  barberBranchAssignments,
  barbers,
  branchStocks,
  branches,
  customRoles,
  products,
  serviceConsumables,
  services,
  stockMovements,
  stockTransferItems,
  stockTransfers,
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

export const enterpriseRoutes = new Hono<AppEnvHono>();

enterpriseRoutes.use('*', authMiddleware, tenantContextMiddleware, subscriptionGuardMiddleware);

// ==================== 1. BARBER ROAMING ====================
enterpriseRoutes.get(
  '/roaming',
  featureGateMiddleware('barber_roaming'),
  rbacMiddleware('barbers.read'),
  async (c) => {
    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;

    const rows = await db
      .select({
        assignment: barberBranchAssignments,
        barberName: barbers.name,
        branchName: branches.name,
      })
      .from(barberBranchAssignments)
      .innerJoin(barbers, eq(barbers.id, barberBranchAssignments.barberId))
      .innerJoin(branches, eq(branches.id, barberBranchAssignments.branchId))
      .where(eq(barberBranchAssignments.tenantId, tenantCtx.tenantId))
      .orderBy(desc(barberBranchAssignments.createdAt));

    return c.json({
      assignments: rows.map((r) => ({
        ...r.assignment,
        barberName: r.barberName,
        branchName: r.branchName,
      })),
    });
  },
);

enterpriseRoutes.post(
  '/roaming',
  featureGateMiddleware('barber_roaming'),
  rbacMiddleware('barbers.write'),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = createBarberRoamingSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Data penugasan roaming barber tidak valid.');
    }

    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;
    const input = parsed.data;

    const [created] = await db
      .insert(barberBranchAssignments)
      .values({
        tenantId: tenantCtx.tenantId,
        barberId: input.barberId,
        branchId: input.branchId,
        validFrom: input.validFrom,
        validTo: input.validTo,
      })
      .returning();

    return c.json({ assignment: created }, 201);
  },
);

enterpriseRoutes.delete(
  '/roaming/:id',
  featureGateMiddleware('barber_roaming'),
  rbacMiddleware('barbers.write'),
  async (c) => {
    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;
    await db
      .delete(barberBranchAssignments)
      .where(
        and(
          eq(barberBranchAssignments.id, c.req.param('id')),
          eq(barberBranchAssignments.tenantId, tenantCtx.tenantId),
        ),
      );
    return c.json({ ok: true });
  },
);

// ==================== 2. CUSTOM ROLES ====================
enterpriseRoutes.get(
  '/roles',
  featureGateMiddleware('custom_roles'),
  rbacMiddleware('users.read'),
  async (c) => {
    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;
    const rows = await db
      .select()
      .from(customRoles)
      .where(eq(customRoles.tenantId, tenantCtx.tenantId))
      .orderBy(asc(customRoles.name));
    return c.json({ roles: rows });
  },
);

enterpriseRoutes.post(
  '/roles',
  featureGateMiddleware('custom_roles'),
  rbacMiddleware('users.write'),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = createCustomRoleSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Data custom role tidak valid.');
    }

    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;
    const [created] = await db
      .insert(customRoles)
      .values({
        tenantId: tenantCtx.tenantId,
        name: parsed.data.name,
        permissionsJson: parsed.data.permissions,
      })
      .returning();
    return c.json({ role: created }, 201);
  },
);

enterpriseRoutes.delete(
  '/roles/:roleId',
  featureGateMiddleware('custom_roles'),
  rbacMiddleware('users.write'),
  async (c) => {
    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;
    await db
      .delete(customRoles)
      .where(
        and(
          eq(customRoles.id, c.req.param('roleId')),
          eq(customRoles.tenantId, tenantCtx.tenantId),
        ),
      );
    return c.json({ ok: true });
  },
);

// ==================== 3. STOCK TRANSFERS ====================
enterpriseRoutes.get(
  '/transfers',
  featureGateMiddleware('stock_transfer'),
  rbacMiddleware('inventory.manage'),
  async (c) => {
    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;

    const transfers = await db
      .select()
      .from(stockTransfers)
      .where(eq(stockTransfers.tenantId, tenantCtx.tenantId))
      .orderBy(desc(stockTransfers.createdAt))
      .limit(60);

    const tenantBranches = await db
      .select({ id: branches.id, name: branches.name })
      .from(branches)
      .where(eq(branches.tenantId, tenantCtx.tenantId));
    const branchMap = new Map(tenantBranches.map((b) => [b.id, b.name]));

    const items =
      transfers.length > 0
        ? await db
            .select()
            .from(stockTransferItems)
            .where(
              inArray(
                stockTransferItems.transferId,
                transfers.map((t) => t.id),
              ),
            )
        : [];

    const itemMap = new Map<string, Array<typeof stockTransferItems.$inferSelect>>();
    for (const it of items) {
      const arr = itemMap.get(it.transferId) ?? [];
      arr.push(it);
      itemMap.set(it.transferId, arr);
    }

    return c.json({
      transfers: transfers.map((t) => ({
        ...t,
        fromBranchName: t.fromBranchId ? (branchMap.get(t.fromBranchId) ?? '-') : 'Gudang Pusat',
        toBranchName: branchMap.get(t.toBranchId) ?? '-',
        items: itemMap.get(t.id) ?? [],
      })),
    });
  },
);

enterpriseRoutes.post(
  '/transfers',
  featureGateMiddleware('stock_transfer'),
  rbacMiddleware('inventory.manage'),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = createStockTransferSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Data transfer stok tidak valid.');
    }

    const db = c.get('db');
    const authUser = c.get('authUser')!;
    const tenantCtx = c.get('tenantCtx')!;
    const input = parsed.data;

    if (input.fromBranchId && input.fromBranchId === input.toBranchId) {
      throw new AppError(400, 'SAME_BRANCH', 'Cabang asal dan tujuan tidak boleh sama.');
    }

    const prodIds = input.items.map((i) => i.productId);
    const prodRows = await db
      .select()
      .from(products)
      .where(and(eq(products.tenantId, tenantCtx.tenantId), inArray(products.id, prodIds)));
    const prodMap = new Map(prodRows.map((p) => [p.id, p]));

    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const transferNumber = `TRF-${stamp}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const created = await db.transaction(async (tx) => {
      const [tf] = await tx
        .insert(stockTransfers)
        .values({
          tenantId: tenantCtx.tenantId,
          transferNumber,
          fromBranchId: input.fromBranchId ?? null,
          toBranchId: input.toBranchId,
          status: 'in_transit',
          requestedByUserId: authUser.userId,
          notes: input.notes ?? null,
        })
        .returning();

      for (const item of input.items) {
        const prod = prodMap.get(item.productId);
        if (!prod) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produk transfer tidak ditemukan.');

        await tx.insert(stockTransferItems).values({
          transferId: tf.id,
          productId: prod.id,
          productName: prod.name,
          qtySent: item.qtySent,
        });

        // Deduct from source branch if fromBranchId is set
        if (input.fromBranchId) {
          const [srcStock] = await tx
            .select()
            .from(branchStocks)
            .where(
              and(
                eq(branchStocks.tenantId, tenantCtx.tenantId),
                eq(branchStocks.branchId, input.fromBranchId),
                eq(branchStocks.productId, prod.id),
              ),
            )
            .limit(1);

          const nextSrcQty = Math.max(0, (srcStock?.qtyOnHand ?? 0) - item.qtySent);
          if (srcStock) {
            await tx
              .update(branchStocks)
              .set({ qtyOnHand: nextSrcQty, updatedAt: new Date() })
              .where(eq(branchStocks.id, srcStock.id));
          } else {
            await tx.insert(branchStocks).values({
              tenantId: tenantCtx.tenantId,
              branchId: input.fromBranchId,
              productId: prod.id,
              qtyOnHand: nextSrcQty,
            });
          }

          await tx.insert(stockMovements).values({
            tenantId: tenantCtx.tenantId,
            branchId: input.fromBranchId,
            productId: prod.id,
            movementType: 'transfer_out',
            qtyDelta: -item.qtySent,
            qtyAfter: nextSrcQty,
            referenceType: 'stock_transfer',
            referenceId: tf.id,
            note: `Kirim transfer ${transferNumber}`,
            createdByUserId: authUser.userId,
          });
        }
      }

      return tf;
    });

    return c.json({ transfer: created }, 201);
  },
);

enterpriseRoutes.post(
  '/transfers/:transferId/receive',
  featureGateMiddleware('stock_transfer'),
  rbacMiddleware('inventory.manage'),
  async (c) => {
    const db = c.get('db');
    const authUser = c.get('authUser')!;
    const tenantCtx = c.get('tenantCtx')!;
    const transferId = c.req.param('transferId');

    const [tf] = await db
      .select()
      .from(stockTransfers)
      .where(and(eq(stockTransfers.id, transferId), eq(stockTransfers.tenantId, tenantCtx.tenantId)))
      .limit(1);

    if (!tf) throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer stok tidak ditemukan.');
    if (tf.status !== 'in_transit') {
      throw new AppError(400, 'TRANSFER_ALREADY_PROCESSED', 'Transfer stok sudah diterima/selesai.');
    }

    const items = await db
      .select()
      .from(stockTransferItems)
      .where(eq(stockTransferItems.transferId, tf.id));

    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(stockTransfers)
        .set({ status: 'received', receivedByUserId: authUser.userId, receivedAt: now })
        .where(eq(stockTransfers.id, tf.id));

      for (const item of items) {
        await tx
          .update(stockTransferItems)
          .set({ qtyReceived: item.qtySent })
          .where(eq(stockTransferItems.id, item.id));

        const [dstStock] = await tx
          .select()
          .from(branchStocks)
          .where(
            and(
              eq(branchStocks.tenantId, tenantCtx.tenantId),
              eq(branchStocks.branchId, tf.toBranchId),
              eq(branchStocks.productId, item.productId),
            ),
          )
          .limit(1);

        const nextQty = (dstStock?.qtyOnHand ?? 0) + item.qtySent;
        if (dstStock) {
          await tx
            .update(branchStocks)
            .set({ qtyOnHand: nextQty, updatedAt: now })
            .where(eq(branchStocks.id, dstStock.id));
        } else {
          await tx.insert(branchStocks).values({
            tenantId: tenantCtx.tenantId,
            branchId: tf.toBranchId,
            productId: item.productId,
            qtyOnHand: nextQty,
          });
        }

        await tx.insert(stockMovements).values({
          tenantId: tenantCtx.tenantId,
          branchId: tf.toBranchId,
          productId: item.productId,
          movementType: 'transfer_in',
          qtyDelta: item.qtySent,
          qtyAfter: nextQty,
          referenceType: 'stock_transfer',
          referenceId: tf.id,
          note: `Terima transfer ${tf.transferNumber}`,
          createdByUserId: authUser.userId,
        });
      }

      await tx.insert(auditLogs).values({
        tenantId: tenantCtx.tenantId,
        branchId: tf.toBranchId,
        actorUserId: authUser.userId,
        actorRole: authUser.baseRole,
        action: 'stock_transfer_received',
        entityType: 'stock_transfer',
        entityId: tf.id,
        summary: `Transfer stok ${tf.transferNumber} diterima (${items.length} produk).`,
      });
    });

    return c.json({ ok: true, status: 'received' });
  },
);

// ==================== 4. CONSUMABLES / HPP ====================
enterpriseRoutes.get(
  '/consumables',
  featureGateMiddleware('consumables_hpp'),
  rbacMiddleware('services.read'),
  async (c) => {
    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;

    const rows = await db
      .select({
        mapping: serviceConsumables,
        serviceName: services.name,
        servicePrice: services.defaultPrice,
        productName: products.name,
        productUnit: products.unit,
        productCostPrice: products.costPrice,
      })
      .from(serviceConsumables)
      .innerJoin(services, eq(services.id, serviceConsumables.serviceId))
      .innerJoin(products, eq(products.id, serviceConsumables.productId))
      .where(eq(serviceConsumables.tenantId, tenantCtx.tenantId));

    return c.json({
      consumables: rows.map((r) => ({
        id: r.mapping.id,
        serviceId: r.mapping.serviceId,
        serviceName: r.serviceName,
        servicePrice: r.servicePrice,
        productId: r.mapping.productId,
        productName: r.productName,
        productUnit: r.productUnit,
        qtyPerService: r.mapping.qtyPerService,
        estimatedHpp: r.productCostPrice * r.mapping.qtyPerService,
      })),
    });
  },
);

enterpriseRoutes.put(
  '/consumables',
  featureGateMiddleware('consumables_hpp'),
  rbacMiddleware('services.write'),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = upsertServiceConsumableSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Data bahan habis pakai tidak valid.');
    }

    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;
    const input = parsed.data;

    const [row] = await db
      .insert(serviceConsumables)
      .values({
        tenantId: tenantCtx.tenantId,
        serviceId: input.serviceId,
        productId: input.productId,
        qtyPerService: input.qtyPerService,
      })
      .onConflictDoUpdate({
        target: [serviceConsumables.serviceId, serviceConsumables.productId],
        set: { qtyPerService: input.qtyPerService },
      })
      .returning();

    return c.json({ consumable: row });
  },
);

enterpriseRoutes.delete(
  '/consumables/:id',
  featureGateMiddleware('consumables_hpp'),
  rbacMiddleware('services.write'),
  async (c) => {
    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;
    await db
      .delete(serviceConsumables)
      .where(
        and(
          eq(serviceConsumables.id, c.req.param('id')),
          eq(serviceConsumables.tenantId, tenantCtx.tenantId),
        ),
      );
    return c.json({ ok: true });
  },
);

// ==================== 5. CUSTOM BOOKING DOMAIN (WHITE-LABEL) ====================
enterpriseRoutes.patch(
  '/branches/:branchId/custom-domain',
  featureGateMiddleware('custom_booking_domain'),
  rbacMiddleware('branches.write'),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = updateBranchCustomDomainSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Format custom domain tidak valid.');
    }

    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;
    const branchId = c.req.param('branchId');

    const [updated] = await db
      .update(branches)
      .set({ customDomain: parsed.data.customDomain, updatedAt: new Date() })
      .where(and(eq(branches.id, branchId), eq(branches.tenantId, tenantCtx.tenantId)))
      .returning();

    if (!updated) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');

    return c.json({ branch: updated });
  },
);
