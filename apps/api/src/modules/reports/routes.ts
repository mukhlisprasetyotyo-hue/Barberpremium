import { and, eq, gte, inArray, lte } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  branches,
  expenses,
  transactionItems,
  transactionPayments,
  transactions,
} from '../../db/schema/index.js';
import type { AppEnvHono } from '../../middlewares/context.js';
import {
  assertBranchAccess,
  authMiddleware,
  featureGateMiddleware,
  rbacMiddleware,
  subscriptionGuardMiddleware,
  tenantContextMiddleware,
} from '../../middlewares/guards.js';

export const reportsRoutes = new Hono<AppEnvHono>();

reportsRoutes.use('*', authMiddleware, tenantContextMiddleware, subscriptionGuardMiddleware);

function defaultRange() {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const from = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  return { from, to };
}

// 1. Financial Report Summary (Branch or All Branches for Owner)
reportsRoutes.get('/summary', rbacMiddleware('reports.branch'), async (c) => {
  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const def = defaultRange();
  const from = c.req.query('from') ?? def.from;
  const to = c.req.query('to') ?? def.to;
  const branchId = c.req.query('branchId');

  if (branchId) {
    await assertBranchAccess(db, authUser, tenantCtx.tenantId, branchId);
  }

  const trxCond = [
    eq(transactions.tenantId, tenantCtx.tenantId),
    gte(transactions.trxDate, from),
    lte(transactions.trxDate, to),
  ];
  if (branchId) trxCond.push(eq(transactions.branchId, branchId));

  const allTrx = await db.select().from(transactions).where(and(...trxCond));
  const completedTrx = allTrx.filter((t) => t.status === 'completed');
  const voidCount = allTrx.filter((t) => t.status === 'void').length;

  const expCond = [
    eq(expenses.tenantId, tenantCtx.tenantId),
    eq(expenses.isDeleted, false),
    gte(expenses.expenseDate, from),
    lte(expenses.expenseDate, to),
  ];
  if (branchId) expCond.push(eq(expenses.branchId, branchId));

  const allExpenses = await db.select().from(expenses).where(and(...expCond));

  const totalRevenue = completedTrx.reduce((s, t) => s + t.total, 0);
  const totalSubtotal = completedTrx.reduce((s, t) => s + t.subtotal, 0);
  const totalDiscount = completedTrx.reduce((s, t) => s + t.discountAmount, 0);
  const totalCommission = completedTrx.reduce((s, t) => s + t.barberCommissionAmount, 0);
  const totalExpenses = allExpenses.reduce((s, e) => s + e.amount, 0);
  const netProfit = totalRevenue - totalExpenses;
  const trxCount = completedTrx.length;
  const averageTransaction = trxCount > 0 ? Math.round(totalRevenue / trxCount) : 0;

  // Breakdown by payment method (accurately attributes Split Payment legs from transaction_payments)
  const pmMap = new Map<string, { method: string; trxCount: number; revenue: number }>();
  const paymentRows =
    completedTrx.length > 0
      ? await db
          .select({
            transactionId: transactionPayments.transactionId,
            method: transactionPayments.method,
            amount: transactionPayments.amount,
          })
          .from(transactionPayments)
          .where(
            inArray(
              transactionPayments.transactionId,
              completedTrx.map((t) => t.id),
            ),
          )
      : [];

  if (paymentRows.length > 0) {
    for (const p of paymentRows) {
      const cur = pmMap.get(p.method) ?? { method: p.method, trxCount: 0, revenue: 0 };
      cur.trxCount += 1;
      cur.revenue += p.amount;
      pmMap.set(p.method, cur);
    }
  } else {
    for (const t of completedTrx) {
      const cur = pmMap.get(t.paymentMethod) ?? { method: t.paymentMethod, trxCount: 0, revenue: 0 };
      cur.trxCount += 1;
      cur.revenue += t.total;
      pmMap.set(t.paymentMethod, cur);
    }
  }

  // Breakdown by barber
  const barberMap = new Map<
    string,
    { barberId: string; barberName: string; trxCount: number; revenue: number; commission: number }
  >();
  for (const t of completedTrx) {
    const cur = barberMap.get(t.barberId) ?? {
      barberId: t.barberId,
      barberName: t.barberName,
      trxCount: 0,
      revenue: 0,
      commission: 0,
    };
    cur.trxCount += 1;
    cur.revenue += t.total;
    cur.commission += t.barberCommissionAmount;
    barberMap.set(t.barberId, cur);
  }

  // Breakdown by service/product item
  const itemRows =
    completedTrx.length > 0
      ? await db
          .select()
          .from(transactionItems)
          .where(
            inArray(
              transactionItems.transactionId,
              completedTrx.map((t) => t.id),
            ),
          )
      : [];

  const itemMap = new Map<string, { name: string; itemType: string; qty: number; revenue: number }>();
  for (const it of itemRows) {
    const key = `${it.itemType}:${it.itemName}`;
    const cur = itemMap.get(key) ?? { name: it.itemName, itemType: it.itemType, qty: 0, revenue: 0 };
    cur.qty += it.qty;
    cur.revenue += it.lineTotal;
    itemMap.set(key, cur);
  }

  // Breakdown by expense category
  const expCatMap = new Map<string, { category: string; count: number; total: number }>();
  for (const e of allExpenses) {
    const cur = expCatMap.get(e.category) ?? { category: e.category, count: 0, total: 0 };
    cur.count += 1;
    cur.total += e.amount;
    expCatMap.set(e.category, cur);
  }

  // Daily series
  const dailyMap = new Map<
    string,
    { date: string; revenue: number; expenses: number; netProfit: number; trxCount: number }
  >();
  for (const t of completedTrx) {
    const cur = dailyMap.get(t.trxDate) ?? {
      date: t.trxDate,
      revenue: 0,
      expenses: 0,
      netProfit: 0,
      trxCount: 0,
    };
    cur.revenue += t.total;
    cur.trxCount += 1;
    dailyMap.set(t.trxDate, cur);
  }
  for (const e of allExpenses) {
    const cur = dailyMap.get(e.expenseDate) ?? {
      date: e.expenseDate,
      revenue: 0,
      expenses: 0,
      netProfit: 0,
      trxCount: 0,
    };
    cur.expenses += e.amount;
    dailyMap.set(e.expenseDate, cur);
  }
  const dailySeries = Array.from(dailyMap.values())
    .map((d) => ({ ...d, netProfit: d.revenue - d.expenses }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return c.json({
    period: { from, to },
    summary: {
      totalRevenue,
      totalSubtotal,
      totalDiscount,
      totalCommission,
      totalExpenses,
      netProfit,
      trxCount,
      voidCount,
      averageTransaction,
    },
    byPaymentMethod: Array.from(pmMap.values()),
    byBarber: Array.from(barberMap.values()).sort((a, b) => b.revenue - a.revenue),
    byItem: Array.from(itemMap.values()).sort((a, b) => b.revenue - a.revenue),
    byExpenseCategory: Array.from(expCatMap.values()).sort((a, b) => b.total - a.total),
    dailySeries,
  });
});

// 2. Multi-Branch Consolidated Dashboard & Comparison (Bisnis & Enterprise only)
reportsRoutes.get(
  '/consolidated',
  rbacMiddleware('reports.consolidated'),
  featureGateMiddleware('multi_branch_consolidation'),
  async (c) => {
    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;
    const def = defaultRange();
    const from = c.req.query('from') ?? def.from;
    const to = c.req.query('to') ?? def.to;

    const tenantBranches = await db
      .select()
      .from(branches)
      .where(and(eq(branches.tenantId, tenantCtx.tenantId), eq(branches.isDeleted, false)));

    const completedTrx = await db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.tenantId, tenantCtx.tenantId),
          eq(transactions.status, 'completed'),
          gte(transactions.trxDate, from),
          lte(transactions.trxDate, to),
        ),
      );

    const allExpenses = await db
      .select()
      .from(expenses)
      .where(
        and(
          eq(expenses.tenantId, tenantCtx.tenantId),
          eq(expenses.isDeleted, false),
          gte(expenses.expenseDate, from),
          lte(expenses.expenseDate, to),
        ),
      );

    const branchLeaderboard = tenantBranches
      .map((b) => {
        const bTrx = completedTrx.filter((t) => t.branchId === b.id);
        const bExp = allExpenses.filter((e) => e.branchId === b.id);
        const revenue = bTrx.reduce((s, t) => s + t.total, 0);
        const commission = bTrx.reduce((s, t) => s + t.barberCommissionAmount, 0);
        const expenseTotal = bExp.reduce((s, e) => s + e.amount, 0);
        const trxCount = bTrx.length;
        return {
          branchId: b.id,
          branchCode: b.code,
          branchName: b.name,
          isArchivedByPlan: b.isArchivedByPlan,
          revenue,
          expenses: expenseTotal,
          commission,
          netProfit: revenue - expenseTotal,
          trxCount,
          averageTicket: trxCount > 0 ? Math.round(revenue / trxCount) : 0,
        };
      })
      .sort((a, b) => b.revenue - a.revenue);

    const totals = branchLeaderboard.reduce(
      (acc, b) => ({
        revenue: acc.revenue + b.revenue,
        expenses: acc.expenses + b.expenses,
        commission: acc.commission + b.commission,
        netProfit: acc.netProfit + b.netProfit,
        trxCount: acc.trxCount + b.trxCount,
      }),
      { revenue: 0, expenses: 0, commission: 0, netProfit: 0, trxCount: 0 },
    );

    return c.json({
      period: { from, to },
      totals,
      branches: branchLeaderboard,
    });
  },
);
