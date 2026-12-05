import {
  createBarberAdjustmentSchema,
  createBarberSettlementSchema,
} from '@barbersuite/shared';
import { and, asc, desc, eq, gte, inArray, isNull, lte } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  auditLogs,
  barberAdjustments,
  barberSettlements,
  barbers,
  branches,
  expenses,
  transactions,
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

export const payrollRoutes = new Hono<AppEnvHono>();

payrollRoutes.use(
  '*',
  authMiddleware,
  tenantContextMiddleware,
  subscriptionGuardMiddleware,
  featureGateMiddleware('barber_full_payroll'),
);

function monthStartStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

// 1. Live Payroll Preview per barber for [from..to]
payrollRoutes.get('/summary', rbacMiddleware('barbers.payroll'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const from = c.req.query('from') ?? monthStartStr();
  const to = c.req.query('to') ?? todayStr();
  const branchId = c.req.query('branchId');

  const barberConditions = [eq(barbers.tenantId, tenantCtx.tenantId), eq(barbers.isDeleted, false)];
  if (branchId) barberConditions.push(eq(barbers.homeBranchId, branchId));

  const barberRows = await db
    .select({ barber: barbers, branchName: branches.name })
    .from(barbers)
    .innerJoin(branches, eq(branches.id, barbers.homeBranchId))
    .where(and(...barberConditions))
    .orderBy(asc(barbers.name));

  const trxConditions = [
    eq(transactions.tenantId, tenantCtx.tenantId),
    eq(transactions.status, 'completed'),
    gte(transactions.trxDate, from),
    lte(transactions.trxDate, to),
  ];
  if (branchId) trxConditions.push(eq(transactions.branchId, branchId));

  const trxRows = await db
    .select({
      barberId: transactions.barberId,
      total: transactions.total,
      commission: transactions.barberCommissionAmount,
    })
    .from(transactions)
    .where(and(...trxConditions));

  const adjConditions = [
    eq(barberAdjustments.tenantId, tenantCtx.tenantId),
    eq(barberAdjustments.approvalStatus, 'approved'),
    isNull(barberAdjustments.settlementId),
    gte(barberAdjustments.adjDate, from),
    lte(barberAdjustments.adjDate, to),
  ];
  if (branchId) adjConditions.push(eq(barberAdjustments.branchId, branchId));

  const adjRows = await db
    .select()
    .from(barberAdjustments)
    .where(and(...adjConditions));

  const summary = barberRows.map(({ barber, branchName }) => {
    const myTrx = trxRows.filter((t) => t.barberId === barber.id);
    const myAdj = adjRows.filter((a) => a.barberId === barber.id);

    const trxCount = myTrx.length;
    const grossRevenue = myTrx.reduce((s, t) => s + t.total, 0);
    const commissionTotal = myTrx.reduce((s, t) => s + t.commission, 0);

    let bonusTotal = 0;
    let kasbonTotal = 0;
    let deductionTotal = 0;
    for (const adj of myAdj) {
      if (adj.type === 'bonus' || adj.type === 'tip') bonusTotal += adj.amount;
      else if (adj.type === 'kasbon') kasbonTotal += adj.amount;
      else if (adj.type === 'deduction') deductionTotal += adj.amount;
    }

    const netPayout =
      barber.baseSalary + commissionTotal + bonusTotal - kasbonTotal - deductionTotal;

    return {
      barberId: barber.id,
      barberName: barber.name,
      homeBranchId: barber.homeBranchId,
      branchName,
      baseSalary: barber.baseSalary,
      trxCount,
      grossRevenue,
      commissionTotal,
      bonusTotal,
      kasbonTotal,
      deductionTotal,
      netPayout,
      unpaidAdjustmentCount: myAdj.length,
    };
  });

  return c.json({ period: { from, to }, summary });
});

// 2. List & Create Barber Adjustments (kasbon, bonus, tip, deduction)
payrollRoutes.get('/adjustments', rbacMiddleware('barbers.payroll'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const barberId = c.req.query('barberId');

  const conditions = [eq(barberAdjustments.tenantId, tenantCtx.tenantId)];
  if (barberId) conditions.push(eq(barberAdjustments.barberId, barberId));

  const rows = await db
    .select({
      adj: barberAdjustments,
      barberName: barbers.name,
      branchName: branches.name,
    })
    .from(barberAdjustments)
    .innerJoin(barbers, eq(barbers.id, barberAdjustments.barberId))
    .innerJoin(branches, eq(branches.id, barberAdjustments.branchId))
    .where(and(...conditions))
    .orderBy(desc(barberAdjustments.adjDate), desc(barberAdjustments.createdAt))
    .limit(100);

  return c.json({
    adjustments: rows.map((r) => ({
      ...r.adj,
      barberName: r.barberName,
      branchName: r.branchName,
    })),
  });
});

payrollRoutes.post('/adjustments', rbacMiddleware('barbers.payroll'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createBarberAdjustmentSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data adjustment barber belum valid.');
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const input = parsed.data;

  const [barber] = await db
    .select()
    .from(barbers)
    .where(and(eq(barbers.id, input.barberId), eq(barbers.tenantId, tenantCtx.tenantId)))
    .limit(1);
  if (!barber) {
    throw new AppError(404, 'BARBER_NOT_FOUND', 'Barber tidak ditemukan.');
  }

  const [created] = await db.transaction(async (tx) => {
    const [adj] = await tx
      .insert(barberAdjustments)
      .values({
        tenantId: tenantCtx.tenantId,
        branchId: input.branchId,
        barberId: input.barberId,
        adjDate: input.adjDate ?? todayStr(),
        type: input.type,
        amount: input.amount,
        note: input.note ?? null,
        approvalStatus: 'approved',
        createdByUserId: authUser.userId,
      })
      .returning();

    await tx.insert(auditLogs).values({
      tenantId: tenantCtx.tenantId,
      branchId: input.branchId,
      actorUserId: authUser.userId,
      actorRole: authUser.baseRole,
      action: 'barber_adjustment_created',
      entityType: 'barber_adjustment',
      entityId: adj.id,
      summary: `Catat ${input.type} Rp ${input.amount.toLocaleString('id-ID')} untuk barber ${barber.name}.`,
    });

    return [adj];
  });

  return c.json({ adjustment: created }, 201);
});

// 3. List & Execute Barber Payroll Settlement
payrollRoutes.get('/settlements', rbacMiddleware('barbers.payroll'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;

  const rows = await db
    .select({
      settlement: barberSettlements,
      branchName: branches.name,
    })
    .from(barberSettlements)
    .innerJoin(branches, eq(branches.id, barberSettlements.branchId))
    .where(eq(barberSettlements.tenantId, tenantCtx.tenantId))
    .orderBy(desc(barberSettlements.paidAt))
    .limit(60);

  return c.json({
    settlements: rows.map((r) => ({ ...r.settlement, branchName: r.branchName })),
  });
});

payrollRoutes.post('/settlements', rbacMiddleware('barbers.payroll'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createBarberSettlementSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data settlement gaji barber belum valid.');
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const input = parsed.data;

  const [barber] = await db
    .select()
    .from(barbers)
    .where(and(eq(barbers.id, input.barberId), eq(barbers.tenantId, tenantCtx.tenantId)))
    .limit(1);
  if (!barber) {
    throw new AppError(404, 'BARBER_NOT_FOUND', 'Barber tidak ditemukan.');
  }

  const trxRows = await db
    .select({ total: transactions.total, commission: transactions.barberCommissionAmount })
    .from(transactions)
    .where(
      and(
        eq(transactions.tenantId, tenantCtx.tenantId),
        eq(transactions.barberId, barber.id),
        eq(transactions.status, 'completed'),
        gte(transactions.trxDate, input.periodFrom),
        lte(transactions.trxDate, input.periodTo),
      ),
    );

  const unpaidAdj = await db
    .select()
    .from(barberAdjustments)
    .where(
      and(
        eq(barberAdjustments.tenantId, tenantCtx.tenantId),
        eq(barberAdjustments.barberId, barber.id),
        eq(barberAdjustments.approvalStatus, 'approved'),
        isNull(barberAdjustments.settlementId),
        gte(barberAdjustments.adjDate, input.periodFrom),
        lte(barberAdjustments.adjDate, input.periodTo),
      ),
    );

  const trxCount = trxRows.length;
  const grossRevenue = trxRows.reduce((s, t) => s + t.total, 0);
  const commissionTotal = trxRows.reduce((s, t) => s + t.commission, 0);
  const baseSalary = input.includeBaseSalary ? barber.baseSalary : 0;

  let bonusTotal = 0;
  let kasbonTotal = 0;
  let deductionTotal = 0;
  for (const adj of unpaidAdj) {
    if (adj.type === 'bonus' || adj.type === 'tip') bonusTotal += adj.amount;
    else if (adj.type === 'kasbon') kasbonTotal += adj.amount;
    else if (adj.type === 'deduction') deductionTotal += adj.amount;
  }

  const netPayout = baseSalary + commissionTotal + bonusTotal - kasbonTotal - deductionTotal;

  const settlement = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(barberSettlements)
      .values({
        tenantId: tenantCtx.tenantId,
        branchId: input.branchId,
        barberId: barber.id,
        barberName: barber.name,
        periodFrom: input.periodFrom,
        periodTo: input.periodTo,
        trxCount,
        grossRevenue,
        commissionTotal,
        baseSalary,
        bonusTotal,
        kasbonTotal,
        deductionTotal,
        netPayout,
        paidByUserId: authUser.userId,
        notes: input.notes ?? null,
      })
      .returning();

    if (unpaidAdj.length > 0) {
      await tx
        .update(barberAdjustments)
        .set({ settlementId: created.id })
        .where(
          inArray(
            barberAdjustments.id,
            unpaidAdj.map((a) => a.id),
          ),
        );
    }

    if (input.recordAsExpense && netPayout > 0) {
      await tx.insert(expenses).values({
        tenantId: tenantCtx.tenantId,
        branchId: input.branchId,
        expenseDate: todayStr(),
        category: 'gaji_komisi',
        title: `Gaji & Komisi ${barber.name} (${input.periodFrom} s/d ${input.periodTo})`,
        amount: netPayout,
        paymentMethod: input.paymentMethod,
        settlementId: created.id,
        createdByUserId: authUser.userId,
      });
    }

    await tx.insert(auditLogs).values({
      tenantId: tenantCtx.tenantId,
      branchId: input.branchId,
      actorUserId: authUser.userId,
      actorRole: authUser.baseRole,
      action: 'barber_settlement_paid',
      entityType: 'barber_settlement',
      entityId: created.id,
      summary: `Settlement gaji ${barber.name} (${input.periodFrom} - ${input.periodTo}) dibayarkan sebesar Rp ${netPayout.toLocaleString('id-ID')}.`,
    });

    return created;
  });

  return c.json({ settlement }, 201);
});
