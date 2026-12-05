import { createExpenseSchema } from '@barbersuite/shared';
import { and, desc, eq, gte, lte } from 'drizzle-orm';
import { Hono } from 'hono';
import { auditLogs, branches, cashShifts, expenses } from '../../db/schema/index.js';
import { AppError } from '../../lib/errors.js';
import type { AppEnvHono } from '../../middlewares/context.js';
import {
  assertBranchAccess,
  authMiddleware,
  rbacMiddleware,
  subscriptionGuardMiddleware,
  tenantContextMiddleware,
} from '../../middlewares/guards.js';

export const expensesRoutes = new Hono<AppEnvHono>();

expensesRoutes.use('*', authMiddleware, tenantContextMiddleware, subscriptionGuardMiddleware);

expensesRoutes.get('/', rbacMiddleware('expenses.read'), async (c) => {
  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const branchId = c.req.query('branchId');
  const from = c.req.query('from');
  const to = c.req.query('to');

  const conditions = [eq(expenses.tenantId, tenantCtx.tenantId), eq(expenses.isDeleted, false)];
  if (branchId) {
    await assertBranchAccess(db, authUser, tenantCtx.tenantId, branchId);
    conditions.push(eq(expenses.branchId, branchId));
  }
  if (from) conditions.push(gte(expenses.expenseDate, from));
  if (to) conditions.push(lte(expenses.expenseDate, to));

  const rows = await db
    .select({
      expense: expenses,
      branchName: branches.name,
    })
    .from(expenses)
    .innerJoin(branches, eq(branches.id, expenses.branchId))
    .where(and(...conditions))
    .orderBy(desc(expenses.expenseDate), desc(expenses.createdAt))
    .limit(150);

  const totalAmount = rows.reduce((sum, r) => sum + r.expense.amount, 0);
  return c.json({
    expenses: rows.map((r) => ({ ...r.expense, branchName: r.branchName })),
    totalAmount,
  });
});

expensesRoutes.post('/', rbacMiddleware('expenses.write'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createExpenseSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data pengeluaran belum valid.', {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const input = parsed.data;

  await assertBranchAccess(db, authUser, tenantCtx.tenantId, input.branchId, { requireWrite: true });

  // Link to active shift if paid in cash while a shift is open
  let linkedShiftId: string | null = null;
  if (input.paymentMethod === 'cash') {
    const [openShift] = await db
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
    linkedShiftId = openShift?.id ?? null;
  }

  const expenseDate = input.expenseDate ?? new Date().toISOString().slice(0, 10);

  const [created] = await db.transaction(async (tx) => {
    const [exp] = await tx
      .insert(expenses)
      .values({
        tenantId: tenantCtx.tenantId,
        branchId: input.branchId,
        shiftId: linkedShiftId,
        expenseDate,
        category: input.category,
        title: input.title,
        amount: input.amount,
        paymentMethod: input.paymentMethod,
        notes: input.notes ?? null,
        createdByUserId: authUser.userId,
      })
      .returning();

    await tx.insert(auditLogs).values({
      tenantId: tenantCtx.tenantId,
      branchId: input.branchId,
      actorUserId: authUser.userId,
      actorRole: authUser.baseRole,
      action: 'expense_created',
      entityType: 'expense',
      entityId: exp.id,
      summary: `Pengeluaran "${exp.title}" (${exp.category}) Rp ${exp.amount.toLocaleString('id-ID')} dicatat.`,
    });

    return [exp];
  });

  return c.json({ expense: created }, 201);
});

expensesRoutes.delete('/:expenseId', rbacMiddleware('expenses.write'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const expenseId = c.req.param('expenseId');

  const [updated] = await db
    .update(expenses)
    .set({ isDeleted: true, updatedAt: new Date() })
    .where(and(eq(expenses.id, expenseId), eq(expenses.tenantId, tenantCtx.tenantId)))
    .returning();

  if (!updated) {
    throw new AppError(404, 'EXPENSE_NOT_FOUND', 'Pengeluaran tidak ditemukan.');
  }

  return c.json({ ok: true });
});
