import {
  buildWhatsAppUrl,
  closeShiftSchema,
  formatRupiah,
  openShiftSchema,
} from '@barbersuite/shared';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDatabase } from '../../db/client.js';
import {
  auditLogs,
  branches,
  cashShifts,
  expenses,
  notifications,
  tenants,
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
import { publishTenantEvent } from '../../realtime/hub.js';

export const shiftsRoutes = new Hono<AppEnvHono>();

shiftsRoutes.use('*', authMiddleware, tenantContextMiddleware, subscriptionGuardMiddleware);

function todayDateStr(): string {
  return new Date().toISOString().slice(0, 10);
}

async function computeShiftLiveTotals(db: Pick<AppDatabase, 'select'>, shiftId: string, openingCash: number) {
  const trxRows = await db
    .select({
      id: transactions.id,
      paymentMethod: transactions.paymentMethod,
      total: transactions.total,
    })
    .from(transactions)
    .where(and(eq(transactions.shiftId, shiftId), eq(transactions.status, 'completed')));

  let expectedCashSales = 0;
  let totalQris = 0;
  let totalTransfer = 0;

  if (trxRows.length > 0) {
    const paymentRows = await db
      .select({
        transactionId: transactionPayments.transactionId,
        method: transactionPayments.method,
        amount: transactionPayments.amount,
      })
      .from(transactionPayments)
      .where(
        inArray(
          transactionPayments.transactionId,
          trxRows.map((t) => t.id),
        ),
      );

    const paymentsByTrx = new Map<string, Array<{ method: string; amount: number }>>();
    for (const p of paymentRows) {
      const arr = paymentsByTrx.get(p.transactionId) ?? [];
      arr.push({ method: p.method, amount: p.amount });
      paymentsByTrx.set(p.transactionId, arr);
    }

    for (const t of trxRows) {
      const splits = paymentsByTrx.get(t.id);
      if (splits && splits.length > 0) {
        for (const sp of splits) {
          if (sp.method === 'cash') expectedCashSales += sp.amount;
          else if (sp.method === 'qris') totalQris += sp.amount;
          else if (sp.method === 'transfer') totalTransfer += sp.amount;
        }
      } else {
        if (t.paymentMethod === 'cash') expectedCashSales += t.total;
        else if (t.paymentMethod === 'qris') totalQris += t.total;
        else if (t.paymentMethod === 'transfer') totalTransfer += t.total;
      }
    }
  }

  const expRows = await db
    .select({ amount: expenses.amount, paymentMethod: expenses.paymentMethod })
    .from(expenses)
    .where(and(eq(expenses.shiftId, shiftId), eq(expenses.isDeleted, false)));

  let expectedCashExpenses = 0;
  for (const e of expRows) {
    if (e.paymentMethod === 'cash') expectedCashExpenses += e.amount;
  }

  const expectedCashDrawer = openingCash + expectedCashSales - expectedCashExpenses;
  return {
    expectedCashSales,
    expectedCashExpenses,
    expectedCashDrawer,
    totalQris,
    totalTransfer,
    trxCount: trxRows.length,
  };
}

// 1. Get active open shift for branch (with live computed totals)
shiftsRoutes.get('/current', rbacMiddleware('shifts.operate'), async (c) => {
  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const branchId = c.req.query('branchId') ?? c.req.header('X-Branch-Id');

  if (!branchId) {
    throw new AppError(400, 'BRANCH_ID_REQUIRED', 'branchId wajib disertakan.');
  }

  await assertBranchAccess(db, authUser, tenantCtx.tenantId, branchId);

  const [openShift] = await db
    .select()
    .from(cashShifts)
    .where(
      and(
        eq(cashShifts.tenantId, tenantCtx.tenantId),
        eq(cashShifts.branchId, branchId),
        eq(cashShifts.status, 'open'),
      ),
    )
    .limit(1);

  if (!openShift) {
    return c.json({ shift: null });
  }

  const live = await computeShiftLiveTotals(db, openShift.id, openShift.openingCash);
  return c.json({
    shift: {
      ...openShift,
      ...live,
    },
  });
});

// 2. List shift history for branch (or all branches for Owner)
shiftsRoutes.get('/', rbacMiddleware('shifts.operate'), async (c) => {
  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const branchId = c.req.query('branchId');

  const conditions = [eq(cashShifts.tenantId, tenantCtx.tenantId)];
  if (branchId) {
    await assertBranchAccess(db, authUser, tenantCtx.tenantId, branchId);
    conditions.push(eq(cashShifts.branchId, branchId));
  }

  const rows = await db
    .select({
      shift: cashShifts,
      branchName: branches.name,
    })
    .from(cashShifts)
    .innerJoin(branches, eq(branches.id, cashShifts.branchId))
    .where(and(...conditions))
    .orderBy(desc(cashShifts.openedAt))
    .limit(50);

  return c.json({
    shifts: rows.map((r) => ({ ...r.shift, branchName: r.branchName })),
  });
});

// 3. Open a new cash shift
shiftsRoutes.post('/open', rbacMiddleware('shifts.operate'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = openShiftSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data buka shift tidak valid.');
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const input = parsed.data;

  await assertBranchAccess(db, authUser, tenantCtx.tenantId, input.branchId, { requireWrite: true });

  const existingOpen = await db
    .select({ id: cashShifts.id })
    .from(cashShifts)
    .where(
      and(
        eq(cashShifts.tenantId, tenantCtx.tenantId),
        eq(cashShifts.branchId, input.branchId),
        eq(cashShifts.status, 'open'),
      ),
    )
    .limit(1);

  if (existingOpen.length > 0) {
    throw new AppError(409, 'SHIFT_ALREADY_OPEN', 'Cabang ini masih memiliki shift yang terbuka.');
  }

  const [userRow] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, authUser.userId))
    .limit(1);

  const [created] = await db
    .insert(cashShifts)
    .values({
      tenantId: tenantCtx.tenantId,
      branchId: input.branchId,
      shiftDate: todayDateStr(),
      openedByUserId: authUser.userId,
      openedByName: userRow?.name ?? 'Kasir',
      openingCash: input.openingCash,
      expectedCashDrawer: input.openingCash,
      status: 'open',
      notes: input.notes ?? null,
    })
    .returning();

  return c.json({ shift: created }, 201);
});

// 4. Close an open shift + calculate exact cash variance + audit log + manual WA closing link
shiftsRoutes.post('/:shiftId/close', rbacMiddleware('shifts.operate'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = closeShiftSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Nominal kas fisik wajib diisi.');
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const shiftId = c.req.param('shiftId');

  const [existing] = await db
    .select()
    .from(cashShifts)
    .where(and(eq(cashShifts.id, shiftId), eq(cashShifts.tenantId, tenantCtx.tenantId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'SHIFT_NOT_FOUND', 'Shift tidak ditemukan.');
  }
  if (existing.status !== 'open') {
    throw new AppError(400, 'SHIFT_ALREADY_CLOSED', 'Shift ini sudah ditutup sebelumnya.');
  }

  const [userRow] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, authUser.userId))
    .limit(1);
  const [branchRow] = await db
    .select({ name: branches.name })
    .from(branches)
    .where(eq(branches.id, existing.branchId))
    .limit(1);
  const [tenantRow] = await db
    .select({ ownerPhone: tenants.ownerPhone })
    .from(tenants)
    .where(eq(tenants.id, tenantCtx.tenantId))
    .limit(1);

  const live = await computeShiftLiveTotals(db, existing.id, existing.openingCash);
  const cashVariance = parsed.data.actualCashCounted - live.expectedCashDrawer;
  const now = new Date();

  const [closed] = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(cashShifts)
      .set({
        closedAt: now,
        closedByUserId: authUser.userId,
        closedByName: userRow?.name ?? 'Kasir',
        expectedCashSales: live.expectedCashSales,
        expectedCashExpenses: live.expectedCashExpenses,
        expectedCashDrawer: live.expectedCashDrawer,
        actualCashCounted: parsed.data.actualCashCounted,
        cashVariance,
        totalQris: live.totalQris,
        totalTransfer: live.totalTransfer,
        trxCount: live.trxCount,
        status: 'closed',
        notes: parsed.data.notes ?? existing.notes,
      })
      .where(eq(cashShifts.id, shiftId))
      .returning();

    await tx.insert(auditLogs).values({
      tenantId: tenantCtx.tenantId,
      branchId: existing.branchId,
      actorUserId: authUser.userId,
      actorRole: authUser.baseRole,
      action: cashVariance !== 0 ? 'shift_close_variance' : 'shift_closed',
      entityType: 'cash_shift',
      entityId: shiftId,
      summary:
        cashVariance !== 0
          ? `Tutup shift ${branchRow?.name ?? ''} dengan selisih kas ${formatRupiah(cashVariance)} (Dihitung ${formatRupiah(parsed.data.actualCashCounted)} vs Seharusnya ${formatRupiah(live.expectedCashDrawer)}).`
          : `Tutup shift ${branchRow?.name ?? ''} seimbang (Kas laci ${formatRupiah(parsed.data.actualCashCounted)}, ${live.trxCount} transaksi).`,
      metadataJson: {
        openingCash: existing.openingCash,
        expectedCashDrawer: live.expectedCashDrawer,
        actualCashCounted: parsed.data.actualCashCounted,
        cashVariance,
      },
    });

    // Anti-Fraud In-App Alert to Owner when cash variance occurs (Bisnis & Enterprise)
    if (cashVariance !== 0 && tenantCtx.subscription.features.anti_fraud_alerts) {
      const owners = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.tenantId, tenantCtx.tenantId), eq(users.baseRole, 'owner')));
      if (owners.length > 0) {
        await tx.insert(notifications).values(
          owners.map((o) => ({
            tenantId: tenantCtx.tenantId,
            branchId: existing.branchId,
            recipientUserId: o.id,
            type: 'cash_variance',
            title: `Alert Selisih Kas — ${branchRow?.name ?? 'Cabang'}`,
            body: `Tutup shift oleh ${userRow?.name ?? 'Kasir'} mencatat selisih kas ${formatRupiah(cashVariance)}.`,
            entityUrl: '/shifts',
          })),
        );
      }
    }

    return [updated];
  });

  if (cashVariance !== 0 && tenantCtx.subscription.features.anti_fraud_alerts) {
    publishTenantEvent(tenantCtx.tenantId, {
      type: 'anti_fraud_alert',
      branchId: existing.branchId,
      payload: { kind: 'cash_variance', variance: cashVariance, shiftId },
    });
  }

  const closingMessage = [
    `*LAPORAN TUTUP SHIFT — ${branchRow?.name ?? tenantCtx.name}*`,
    `Tanggal: ${closed.shiftDate}`,
    `Ditutup oleh: ${closed.closedByName}`,
    `Jumlah Transaksi: ${closed.trxCount}`,
    `-------------------------`,
    `Modal Awal: ${formatRupiah(closed.openingCash)}`,
    `Penjualan Tunai: ${formatRupiah(closed.expectedCashSales)}`,
    `Pengeluaran Tunai: -${formatRupiah(closed.expectedCashExpenses)}`,
    `Seharusnya di Laci: ${formatRupiah(closed.expectedCashDrawer)}`,
    `Kas Fisik Dihitung: ${formatRupiah(closed.actualCashCounted ?? 0)}`,
    `*Selisih Kas: ${formatRupiah(cashVariance)}*`,
    `-------------------------`,
    `Total QRIS: ${formatRupiah(closed.totalQris)}`,
    `Total Transfer: ${formatRupiah(closed.totalTransfer)}`,
  ].join('\n');

  return c.json({
    shift: closed,
    whatsappClosingUrl: tenantRow?.ownerPhone
      ? buildWhatsAppUrl(tenantRow.ownerPhone, closingMessage)
      : null,
    closingText: closingMessage,
  });
});
