import {
  type ThermalReceiptData,
  buildWhatsAppReceiptText,
  buildWhatsAppUrl,
  calculateDiscountAmount,
  checkoutPosSchema,
  normalizePhone,
  voidTransactionSchema,
} from '@barbersuite/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  DEFAULT_LOYALTY_SETTINGS,
  auditLogs,
  barbers,
  branchServicePrices,
  branchStocks,
  branches,
  cashShifts,
  customerBranchStamps,
  customers,
  notifications,
  products,
  serviceConsumables,
  services,
  stockMovements,
  tenants,
  transactionItems,
  transactionPayments,
  transactions,
  users,
} from '../../db/schema/index.js';
import { AppError } from '../../lib/errors.js';
import type { AppEnvHono } from '../../middlewares/context.js';
import {
  assertBranchAccess,
  authMiddleware,
  rbacMiddleware,
  subscriptionGuardMiddleware,
  tenantContextMiddleware,
} from '../../middlewares/guards.js';

export const posRoutes = new Hono<AppEnvHono>();

posRoutes.use('*', authMiddleware, tenantContextMiddleware, subscriptionGuardMiddleware);

function buildReceiptPayload(
  trx: typeof transactions.$inferSelect,
  items: Array<typeof transactionItems.$inferSelect>,
  branch: typeof branches.$inferSelect,
): ThermalReceiptData {
  return {
    shopHeader: branch.receiptHeader || branch.name,
    branchName: branch.name,
    branchAddress: branch.address,
    branchPhone: branch.phone,
    trxNumber: trx.trxNumber,
    createdAtIso: trx.createdAt.toISOString(),
    cashierName: trx.cashierName,
    barberName: trx.barberName,
    customerName: trx.customerName,
    items: items.map((i) => ({
      name: i.itemName,
      qty: i.qty,
      unitPrice: i.unitPrice,
      lineTotal: i.lineTotal,
    })),
    subtotal: trx.subtotal,
    discountAmount: trx.discountAmount,
    total: trx.total,
    paymentMethod: trx.paymentMethod,
    cashReceived: trx.cashReceived,
    cashChange: trx.cashChange,
    footer: branch.receiptFooter,
  };
}

// 1. Atomic POS Checkout (supports online & idempotent offline sync via clientOfflineId)
posRoutes.post('/checkout', rbacMiddleware('pos.operate'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = checkoutPosSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data transaksi POS belum valid.', {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const input = parsed.data;

  // Idempotency check for offline synced transactions
  if (input.clientOfflineId) {
    const [existingOffline] = await db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.tenantId, tenantCtx.tenantId),
          eq(transactions.clientOfflineId, input.clientOfflineId),
        ),
      )
      .limit(1);

    if (existingOffline) {
      const items = await db
        .select()
        .from(transactionItems)
        .where(eq(transactionItems.transactionId, existingOffline.id));
      const [branch] = await db
        .select()
        .from(branches)
        .where(eq(branches.id, existingOffline.branchId))
        .limit(1);
      const receipt = buildReceiptPayload(existingOffline, items, branch);
      return c.json({
        deduplicated: true,
        transaction: { ...existingOffline, items },
        receipt,
        branchLogoPath: branch.receiptLogoPath,
        whatsappReceiptText: buildWhatsAppReceiptText(receipt),
        whatsappReceiptUrl: existingOffline.customerPhone
          ? buildWhatsAppUrl(existingOffline.customerPhone, buildWhatsAppReceiptText(receipt))
          : null,
      });
    }
  }

  // Validate branch belongs to tenant, user is authorized for branch, & branch not archived
  const branch = await assertBranchAccess(db, authUser, tenantCtx.tenantId, input.branchId, {
    requireWrite: true,
  });

  // Validate barber belongs to tenant
  const [barber] = await db
    .select()
    .from(barbers)
    .where(
      and(
        eq(barbers.id, input.barberId),
        eq(barbers.tenantId, tenantCtx.tenantId),
        eq(barbers.isDeleted, false),
      ),
    )
    .limit(1);
  if (!barber) {
    throw new AppError(404, 'BARBER_NOT_FOUND', 'Barber tidak ditemukan.');
  }

  // Resolve cashier name
  const [cashierRow] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, authUser.userId))
    .limit(1);

  // Resolve optional customer
  let resolvedCustomerId: string | null = null;
  let resolvedCustomerName = input.customerName?.trim() || 'Pelanggan Walk-In';
  let resolvedCustomerPhone = input.customerPhone ? normalizePhone(input.customerPhone) : null;

  if (input.customerId) {
    const [cust] = await db
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.id, input.customerId),
          eq(customers.tenantId, tenantCtx.tenantId),
          eq(customers.isDeleted, false),
        ),
      )
      .limit(1);
    if (cust) {
      resolvedCustomerId = cust.id;
      resolvedCustomerName = cust.name;
      resolvedCustomerPhone = cust.phone;
    }
  }

  // Resolve services & branch price overrides + products server-side
  const serviceIds = input.items.filter((i) => i.itemType === 'service').map((i) => i.itemId);
  const productIds = input.items.filter((i) => i.itemType === 'product').map((i) => i.itemId);

  const serviceRows =
    serviceIds.length > 0
      ? await db
          .select()
          .from(services)
          .where(
            and(
              eq(services.tenantId, tenantCtx.tenantId),
              eq(services.isDeleted, false),
              inArray(services.id, serviceIds),
            ),
          )
      : [];

  const overrideRows =
    serviceIds.length > 0
      ? await db
          .select()
          .from(branchServicePrices)
          .where(
            and(
              eq(branchServicePrices.tenantId, tenantCtx.tenantId),
              eq(branchServicePrices.branchId, branch.id),
              inArray(branchServicePrices.serviceId, serviceIds),
            ),
          )
      : [];

  const productRows =
    productIds.length > 0
      ? await db
          .select()
          .from(products)
          .where(
            and(
              eq(products.tenantId, tenantCtx.tenantId),
              eq(products.isDeleted, false),
              inArray(products.id, productIds),
            ),
          )
      : [];

  const serviceMap = new Map(serviceRows.map((s) => [s.id, s]));
  const overrideMap = new Map(overrideRows.map((o) => [o.serviceId, o.priceOverride]));
  const productMap = new Map(productRows.map((p) => [p.id, p]));

  const resolvedItems: Array<{
    itemType: 'service' | 'product';
    serviceId: string | null;
    productId: string | null;
    itemName: string;
    unitPrice: number;
    qty: number;
    lineTotal: number;
    commissionAmount: number;
  }> = [];

  let subtotal = 0;
  let serviceSubtotal = 0;
  let totalServiceQty = 0;
  let productCommissionTotal = 0;

  for (const item of input.items) {
    if (item.itemType === 'service') {
      const svc = serviceMap.get(item.itemId);
      if (!svc) {
        throw new AppError(404, 'SERVICE_NOT_FOUND', 'Salah satu layanan tidak ditemukan.');
      }
      const unitPrice = overrideMap.get(svc.id) ?? svc.defaultPrice;
      const lineTotal = unitPrice * item.qty;
      subtotal += lineTotal;
      serviceSubtotal += lineTotal;
      totalServiceQty += item.qty;
      resolvedItems.push({
        itemType: 'service',
        serviceId: svc.id,
        productId: null,
        itemName: svc.name,
        unitPrice,
        qty: item.qty,
        lineTotal,
        commissionAmount: 0,
      });
    } else {
      const prod = productMap.get(item.itemId);
      if (!prod) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Salah satu produk tidak ditemukan.');
      }
      const lineTotal = prod.sellPrice * item.qty;
      subtotal += lineTotal;
      let prodComm = 0;
      if (prod.commissionType === 'percent') {
        prodComm = Math.round((lineTotal * prod.commissionValue) / 100);
      } else if (prod.commissionType === 'fixed') {
        prodComm = prod.commissionValue * item.qty;
      }
      productCommissionTotal += prodComm;
      resolvedItems.push({
        itemType: 'product',
        serviceId: null,
        productId: prod.id,
        itemName: prod.name,
        unitPrice: prod.sellPrice,
        qty: item.qty,
        lineTotal,
        commissionAmount: prodComm,
      });
    }
  }

  // Strictly NO tax, service charge, or QRIS MDR per product scope
  const discountAmount = calculateDiscountAmount(
    subtotal,
    input.discountType ?? null,
    input.discountValue,
  );
  const total = Math.max(0, subtotal - discountAmount);

  // Validate Split Payment if paymentMethod === 'split'
  if (input.paymentMethod === 'split') {
    if (!tenantCtx.subscription.features.split_payment) {
      throw new AppError(
        403,
        'FEATURE_UPGRADE_REQUIRED',
        'Fitur Split Payment tersedia mulai paket Bisnis.',
      );
    }
    if (!input.payments || input.payments.length < 2) {
      throw new AppError(
        400,
        'INVALID_SPLIT_PAYMENT',
        'Split payment wajib memiliki minimal 2 rincian metode bayar.',
      );
    }
    const splitSum = input.payments.reduce((s, p) => s + p.amount, 0);
    if (splitSum !== total) {
      throw new AppError(
        400,
        'SPLIT_PAYMENT_MISMATCH',
        `Total rincian split payment (Rp ${splitSum.toLocaleString('id-ID')}) harus sama dengan total tagihan (Rp ${total.toLocaleString('id-ID')}).`,
      );
    }
  }

  // Cash change calculation
  let cashReceived: number | null = null;
  let cashChange: number | null = null;
  if (input.paymentMethod === 'cash') {
    cashReceived = input.cashReceived ?? total;
    if (cashReceived < total) {
      throw new AppError(
        400,
        'INSUFFICIENT_CASH',
        'Nominal uang tunai diterima kurang dari total tagihan.',
      );
    }
    cashChange = cashReceived - total;
  }

  // Barber service commission
  let serviceCommission = 0;
  if (serviceSubtotal > 0) {
    const netServiceRevenue = Math.max(
      0,
      serviceSubtotal - Math.round((discountAmount * serviceSubtotal) / Math.max(1, subtotal)),
    );
    if (barber.commissionType === 'percent') {
      serviceCommission = Math.round((netServiceRevenue * barber.commissionValue) / 100);
    } else if (barber.commissionType === 'fixed_per_trx') {
      serviceCommission = barber.commissionValue;
    } else if (barber.commissionType === 'fixed_per_item') {
      serviceCommission = barber.commissionValue * totalServiceQty;
    }
  }
  const barberCommissionAmount = serviceCommission + productCommissionTotal;

  // Find active shift (optional link)
  const [openShift] = await db
    .select({ id: cashShifts.id })
    .from(cashShifts)
    .where(
      and(
        eq(cashShifts.tenantId, tenantCtx.tenantId),
        eq(cashShifts.branchId, branch.id),
        eq(cashShifts.status, 'open'),
      ),
    )
    .limit(1);

  const now = new Date();
  const trxDate = now.toISOString().slice(0, 10);
  const dateCompact = trxDate.replace(/-/g, '');

  const created = await db.transaction(async (tx) => {
    // Atomic daily sequence per branch
    const seqResult = await tx.execute<{ last_seq: number }>(
      sql`INSERT INTO trx_counters (branch_id, trx_date, last_seq)
          VALUES (${branch.id}::uuid, ${trxDate}, 1)
          ON CONFLICT (branch_id, trx_date)
          DO UPDATE SET last_seq = trx_counters.last_seq + 1
          RETURNING last_seq`,
    );
    const seq = Number(seqResult.rows[0]?.last_seq ?? 1);
    const trxNumber = `TRX-${branch.code}-${dateCompact}-${String(seq).padStart(4, '0')}`;

    const [tenantRow] = await tx
      .select({ receiptBrandingJson: tenants.receiptBrandingJson })
      .from(tenants)
      .where(eq(tenants.id, tenantCtx.tenantId))
      .limit(1);
    const loyaltyCfg = {
      ...DEFAULT_LOYALTY_SETTINGS,
      ...(tenantRow?.receiptBrandingJson?.loyalty ?? {}),
    };
    const stampEarned =
      resolvedCustomerId &&
      loyaltyCfg.enabled &&
      total > 0 &&
      total >= loyaltyCfg.minTransaction
        ? 1
        : 0;

    const [trx] = await tx
      .insert(transactions)
      .values({
        tenantId: tenantCtx.tenantId,
        branchId: branch.id,
        shiftId: openShift?.id ?? null,
        trxNumber,
        clientOfflineId: input.clientOfflineId ?? null,
        trxDate,
        cashierUserId: authUser.userId,
        cashierName: cashierRow?.name ?? 'Kasir',
        customerId: resolvedCustomerId,
        customerName: resolvedCustomerName,
        customerPhone: resolvedCustomerPhone,
        barberId: barber.id,
        barberName: barber.name,
        subtotal,
        discountType: input.discountType ?? null,
        discountValue: input.discountValue,
        discountAmount,
        total,
        barberCommissionAmount,
        loyaltyStampEarned: stampEarned,
        paymentMethod: input.paymentMethod,
        cashReceived,
        cashChange,
        notes: input.notes ?? null,
        status: 'completed',
        isOfflineSynced: Boolean(input.clientOfflineId),
      })
      .returning();

    const insertedItems = await tx
      .insert(transactionItems)
      .values(
        resolvedItems.map((it) => ({
          tenantId: tenantCtx.tenantId,
          transactionId: trx.id,
          ...it,
        })),
      )
      .returning();

    // Record transaction_payments (supports single and split payments)
    const paymentEntries =
      input.paymentMethod === 'split' && input.payments
        ? input.payments
        : [{ method: input.paymentMethod, amount: total, referenceNo: null }];

    await tx.insert(transactionPayments).values(
      paymentEntries.map((p) => ({
        tenantId: tenantCtx.tenantId,
        transactionId: trx.id,
        method: p.method,
        amount: p.amount,
        referenceNo: p.referenceNo ?? null,
      })),
    );

    // Deduct branch inventory stocks for tracked retail products (Bisnis & Enterprise)
    if (tenantCtx.subscription.features.inventory_management) {
      for (const it of resolvedItems) {
        if (it.itemType !== 'product' || !it.productId) continue;
        const prod = productMap.get(it.productId);
        if (!prod?.trackStock) continue;

        const [stockRow] = await tx
          .select()
          .from(branchStocks)
          .where(
            and(
              eq(branchStocks.tenantId, tenantCtx.tenantId),
              eq(branchStocks.branchId, branch.id),
              eq(branchStocks.productId, prod.id),
            ),
          )
          .limit(1);

        if (stockRow) {
          const nextQty = Math.max(0, stockRow.qtyOnHand - it.qty);
          await tx
            .update(branchStocks)
            .set({ qtyOnHand: nextQty, updatedAt: now })
            .where(eq(branchStocks.id, stockRow.id));

          await tx.insert(stockMovements).values({
            tenantId: tenantCtx.tenantId,
            branchId: branch.id,
            productId: prod.id,
            movementType: 'sale',
            qtyDelta: -it.qty,
            qtyAfter: nextQty,
            referenceType: 'transaction',
            referenceId: trx.id,
            note: `Penjualan POS ${trxNumber}`,
            createdByUserId: authUser.userId,
          });

          if (nextQty <= stockRow.minStockAlert) {
            const owners = await tx
              .select({ id: users.id })
              .from(users)
              .where(and(eq(users.tenantId, tenantCtx.tenantId), eq(users.baseRole, 'owner')));
            if (owners.length > 0) {
              await tx.insert(notifications).values(
                owners.map((o) => ({
                  tenantId: tenantCtx.tenantId,
                  branchId: branch.id,
                  recipientUserId: o.id,
                  type: 'low_stock',
                  title: `Stok Menipis — ${prod.name}`,
                  body: `Sisa stok "${prod.name}" di ${branch.name} tinggal ${nextQty} ${prod.unit} (batas min. ${stockRow.minStockAlert}).`,
                  entityUrl: '/inventory',
                })),
              );
            }
          }
        }
      }
    }

    // Enterprise Consumables / HPP: auto-deduct mapped consumable supplies per service sold
    if (tenantCtx.subscription.features.consumables_hpp && serviceIds.length > 0) {
      const consumableMaps = await tx
        .select()
        .from(serviceConsumables)
        .where(
          and(
            eq(serviceConsumables.tenantId, tenantCtx.tenantId),
            inArray(serviceConsumables.serviceId, serviceIds),
          ),
        );

      for (const it of resolvedItems) {
        if (it.itemType !== 'service' || !it.serviceId) continue;
        const mapsForSvc = consumableMaps.filter((m) => m.serviceId === it.serviceId);
        for (const cmap of mapsForSvc) {
          const totalDeduct = cmap.qtyPerService * it.qty;
          const [stockRow] = await tx
            .select()
            .from(branchStocks)
            .where(
              and(
                eq(branchStocks.tenantId, tenantCtx.tenantId),
                eq(branchStocks.branchId, branch.id),
                eq(branchStocks.productId, cmap.productId),
              ),
            )
            .limit(1);

          if (stockRow) {
            const nextQty = Math.max(0, stockRow.qtyOnHand - totalDeduct);
            await tx
              .update(branchStocks)
              .set({ qtyOnHand: nextQty, updatedAt: now })
              .where(eq(branchStocks.id, stockRow.id));

            await tx.insert(stockMovements).values({
              tenantId: tenantCtx.tenantId,
              branchId: branch.id,
              productId: cmap.productId,
              movementType: 'consumable_use',
              qtyDelta: -totalDeduct,
              qtyAfter: nextQty,
              referenceType: 'transaction',
              referenceId: trx.id,
              note: `Pemakaian bahan layanan ${it.itemName} (${trxNumber})`,
              createdByUserId: authUser.userId,
            });
          }
        }
      }
    }

    if (resolvedCustomerId) {
      await tx
        .update(customers)
        .set({
          visitCount: sql`${customers.visitCount} + 1`,
          totalSpent: sql`${customers.totalSpent} + ${total}`,
          stampBalance: sql`${customers.stampBalance} + ${stampEarned}`,
          lastVisitAt: now,
          updatedAt: now,
        })
        .where(eq(customers.id, resolvedCustomerId));

      // Per-branch stamp ledger (used on Basic/Bisnis; Enterprise shares global customers.stampBalance)
      if (stampEarned > 0) {
        await tx
          .insert(customerBranchStamps)
          .values({
            tenantId: tenantCtx.tenantId,
            customerId: resolvedCustomerId,
            branchId: branch.id,
            stampBalance: stampEarned,
          })
          .onConflictDoUpdate({
            target: [customerBranchStamps.customerId, customerBranchStamps.branchId],
            set: {
              stampBalance: sql`${customerBranchStamps.stampBalance} + ${stampEarned}`,
              updatedAt: now,
            },
          });
      }
    }

    // Log high discount (>= 30%) in audit_logs for anti-fraud visibility
    const discountPct = subtotal > 0 ? (discountAmount / subtotal) * 100 : 0;
    if (discountPct >= 30) {
      await tx.insert(auditLogs).values({
        tenantId: tenantCtx.tenantId,
        branchId: branch.id,
        actorUserId: authUser.userId,
        actorRole: authUser.baseRole,
        action: 'high_discount',
        entityType: 'transaction',
        entityId: trx.id,
        summary: `Diskon tinggi ${Math.round(discountPct)}% (${trxNumber}) diberikan oleh ${cashierRow?.name ?? 'Kasir'}.`,
        metadataJson: { subtotal, discountAmount, total },
      });
    }

    return { trx, items: insertedItems };
  });

  const receipt = buildReceiptPayload(created.trx, created.items, branch);
  const waText = buildWhatsAppReceiptText(receipt);

  return c.json(
    {
      deduplicated: false,
      transaction: { ...created.trx, items: created.items },
      receipt,
      branchLogoPath: branch.receiptLogoPath,
      whatsappReceiptText: waText,
      whatsappReceiptUrl: created.trx.customerPhone
        ? buildWhatsAppUrl(created.trx.customerPhone, waText)
        : null,
    },
    201,
  );
});

// 2. List transactions for branch / date
posRoutes.get('/transactions', rbacMiddleware('pos.operate'), async (c) => {
  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const branchId = c.req.query('branchId');
  const date = c.req.query('date');

  if (branchId) {
    await assertBranchAccess(db, authUser, tenantCtx.tenantId, branchId);
  }

  const conditions = [eq(transactions.tenantId, tenantCtx.tenantId)];
  if (branchId) conditions.push(eq(transactions.branchId, branchId));
  if (date) conditions.push(eq(transactions.trxDate, date));

  const trxRows = await db
    .select()
    .from(transactions)
    .where(and(...conditions))
    .orderBy(desc(transactions.createdAt))
    .limit(100);

  if (trxRows.length === 0) {
    return c.json({ transactions: [] });
  }

  const itemRows = await db
    .select()
    .from(transactionItems)
    .where(
      inArray(
        transactionItems.transactionId,
        trxRows.map((t) => t.id),
      ),
    );

  const itemsByTrx = new Map<string, Array<typeof transactionItems.$inferSelect>>();
  for (const item of itemRows) {
    const arr = itemsByTrx.get(item.transactionId) ?? [];
    arr.push(item);
    itemsByTrx.set(item.transactionId, arr);
  }

  return c.json({
    transactions: trxRows.map((t) => ({
      ...t,
      items: itemsByTrx.get(t.id) ?? [],
    })),
  });
});

// 3. Get single transaction with custom branch receipt payload & WA URL
posRoutes.get('/transactions/:trxId', rbacMiddleware('pos.operate'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const trxId = c.req.param('trxId');

  const [trx] = await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.id, trxId), eq(transactions.tenantId, tenantCtx.tenantId)))
    .limit(1);

  if (!trx) {
    throw new AppError(404, 'TRANSACTION_NOT_FOUND', 'Transaksi tidak ditemukan.');
  }

  const items = await db
    .select()
    .from(transactionItems)
    .where(eq(transactionItems.transactionId, trx.id));

  const [branch] = await db
    .select()
    .from(branches)
    .where(eq(branches.id, trx.branchId))
    .limit(1);

  const receipt = buildReceiptPayload(trx, items, branch);
  const waText = buildWhatsAppReceiptText(receipt);

  return c.json({
    transaction: { ...trx, items },
    receipt,
    branchLogoPath: branch.receiptLogoPath,
    whatsappReceiptText: waText,
    whatsappReceiptUrl: trx.customerPhone ? buildWhatsAppUrl(trx.customerPhone, waText) : null,
  });
});

// 4. Void transaction (Owner & Branch Manager only via rbacMiddleware('pos.void'))
posRoutes.post('/transactions/:trxId/void', rbacMiddleware('pos.void'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = voidTransactionSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Alasan void minimal 3 karakter.');
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const trxId = c.req.param('trxId');

  const [existing] = await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.id, trxId), eq(transactions.tenantId, tenantCtx.tenantId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'TRANSACTION_NOT_FOUND', 'Transaksi tidak ditemukan.');
  }
  if (existing.status === 'void') {
    throw new AppError(400, 'ALREADY_VOID', 'Transaksi ini sudah di-void sebelumnya.');
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(transactions)
      .set({
        status: 'void',
        voidReason: parsed.data.reason,
        voidedAt: now,
        voidedByUserId: authUser.userId,
      })
      .where(eq(transactions.id, trxId));

    if (existing.customerId) {
      await tx
        .update(customers)
        .set({
          visitCount: sql`GREATEST(0, ${customers.visitCount} - 1)`,
          totalSpent: sql`GREATEST(0, ${customers.totalSpent} - ${existing.total})`,
          stampBalance: sql`GREATEST(0, ${customers.stampBalance} - ${existing.loyaltyStampEarned})`,
          updatedAt: now,
        })
        .where(eq(customers.id, existing.customerId));
    }

    // Revert branch stock for tracked products on Void
    if (tenantCtx.subscription.features.inventory_management) {
      const itemsToRevert = await tx
        .select()
        .from(transactionItems)
        .where(eq(transactionItems.transactionId, existing.id));

      for (const it of itemsToRevert) {
        if (it.itemType !== 'product' || !it.productId) continue;
        const [stockRow] = await tx
          .select()
          .from(branchStocks)
          .where(
            and(
              eq(branchStocks.tenantId, tenantCtx.tenantId),
              eq(branchStocks.branchId, existing.branchId),
              eq(branchStocks.productId, it.productId),
            ),
          )
          .limit(1);

        if (stockRow) {
          const nextQty = stockRow.qtyOnHand + it.qty;
          await tx
            .update(branchStocks)
            .set({ qtyOnHand: nextQty, updatedAt: now })
            .where(eq(branchStocks.id, stockRow.id));

          await tx.insert(stockMovements).values({
            tenantId: tenantCtx.tenantId,
            branchId: existing.branchId,
            productId: it.productId,
            movementType: 'void_revert',
            qtyDelta: it.qty,
            qtyAfter: nextQty,
            referenceType: 'transaction',
            referenceId: existing.id,
            note: `Revert stok void ${existing.trxNumber}`,
            createdByUserId: authUser.userId,
          });
        }
      }
    }

    await tx.insert(auditLogs).values({
      tenantId: tenantCtx.tenantId,
      branchId: existing.branchId,
      actorUserId: authUser.userId,
      actorRole: authUser.baseRole,
      action: 'trx_void',
      entityType: 'transaction',
      entityId: existing.id,
      summary: `Transaksi ${existing.trxNumber} (Rp ${existing.total.toLocaleString('id-ID')}) di-VOID: ${parsed.data.reason}`,
      metadataJson: { total: existing.total, reason: parsed.data.reason },
    });
  });

  return c.json({ ok: true, status: 'void' });
});
