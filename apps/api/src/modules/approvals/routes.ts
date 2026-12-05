import {
  createApprovalRequestSchema,
  reviewApprovalRequestSchema,
} from '@barbersuite/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  approvalRequests,
  auditLogs,
  barberAdjustments,
  branches,
  customers,
  notifications,
  transactions,
  users,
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
import { publishTenantEvent } from '../../realtime/hub.js';

export const approvalsRoutes = new Hono<AppEnvHono>();

approvalsRoutes.use(
  '*',
  authMiddleware,
  tenantContextMiddleware,
  subscriptionGuardMiddleware,
  featureGateMiddleware('in_app_approvals'),
);

// 1. List approval requests
approvalsRoutes.get('/', async (c) => {
  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const status = c.req.query('status');

  const conditions = [eq(approvalRequests.tenantId, tenantCtx.tenantId)];
  if (status) conditions.push(eq(approvalRequests.status, status));
  if (authUser.baseRole === 'cashier' || authUser.baseRole === 'barber') {
    conditions.push(eq(approvalRequests.requestedByUserId, authUser.userId));
  }

  const rows = await db
    .select({
      req: approvalRequests,
      branchName: branches.name,
    })
    .from(approvalRequests)
    .innerJoin(branches, eq(branches.id, approvalRequests.branchId))
    .where(and(...conditions))
    .orderBy(desc(approvalRequests.createdAt))
    .limit(100);

  return c.json({
    approvals: rows.map((r) => ({ ...r.req, branchName: r.branchName })),
  });
});

// 2. Submit remote approval request (Void, High Discount, Kasbon) -> notifies Owner/Manager + SSE
approvalsRoutes.post('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createApprovalRequestSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data pengajuan approval belum valid.');
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const input = parsed.data;

  const [requester] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, authUser.userId))
    .limit(1);

  const [branch] = await db
    .select({ id: branches.id, name: branches.name })
    .from(branches)
    .where(and(eq(branches.id, input.branchId), eq(branches.tenantId, tenantCtx.tenantId)))
    .limit(1);
  if (!branch) {
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');
  }

  const approvers = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.tenantId, tenantCtx.tenantId),
        eq(users.isActive, true),
        inArray(users.baseRole, ['owner', 'branch_manager']),
      ),
    );

  const created = await db.transaction(async (tx) => {
    const [req] = await tx
      .insert(approvalRequests)
      .values({
        tenantId: tenantCtx.tenantId,
        branchId: branch.id,
        requestType: input.requestType,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        payloadJson: input.payload ?? null,
        reason: input.reason,
        requestedByUserId: authUser.userId,
        requestedByName: requester?.name ?? 'Staf',
        status: 'pending',
      })
      .returning();

    if (approvers.length > 0) {
      await tx.insert(notifications).values(
        approvers.map((ap) => ({
          tenantId: tenantCtx.tenantId,
          branchId: branch.id,
          recipientUserId: ap.id,
          type: 'approval_needed',
          title: `Permintaan Approval (${input.requestType}) — ${branch.name}`,
          body: `${requester?.name ?? 'Staf'} mengajukan ${input.requestType}: "${input.reason}"`,
          entityUrl: '/approvals',
        })),
      );
    }

    return req;
  });

  publishTenantEvent(tenantCtx.tenantId, {
    type: 'approval_needed',
    branchId: branch.id,
    payload: { approvalId: created.id, requestType: created.requestType, reason: created.reason },
  });

  return c.json({ approval: created }, 201);
});

// 3. Review (Approve/Reject) remote approval request -> auto-executes approved Void or Kasbon!
approvalsRoutes.post('/:approvalId/review', rbacMiddleware('approvals.review'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = reviewApprovalRequestSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Keputusan review tidak valid.');
  }

  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const approvalId = c.req.param('approvalId');

  const [existing] = await db
    .select()
    .from(approvalRequests)
    .where(and(eq(approvalRequests.id, approvalId), eq(approvalRequests.tenantId, tenantCtx.tenantId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'APPROVAL_NOT_FOUND', 'Pengajuan approval tidak ditemukan.');
  }
  if (existing.status !== 'pending') {
    throw new AppError(400, 'APPROVAL_ALREADY_REVIEWED', 'Pengajuan ini sudah diproses.');
  }

  const [reviewer] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, authUser.userId))
    .limit(1);

  const now = new Date();
  const { decision, reviewNote } = parsed.data;

  await db.transaction(async (tx) => {
    await tx
      .update(approvalRequests)
      .set({
        status: decision,
        reviewedByUserId: authUser.userId,
        reviewedByName: reviewer?.name ?? authUser.baseRole,
        reviewedAt: now,
        reviewNote: reviewNote ?? null,
      })
      .where(eq(approvalRequests.id, approvalId));

    // Auto-execute approved Void Transaction
    if (decision === 'approved' && existing.requestType === 'void_trx' && existing.entityId) {
      const [trx] = await tx
        .select()
        .from(transactions)
        .where(
          and(eq(transactions.id, existing.entityId), eq(transactions.tenantId, tenantCtx.tenantId)),
        )
        .limit(1);

      if (trx && trx.status === 'completed') {
        await tx
          .update(transactions)
          .set({
            status: 'void',
            voidReason: `Approved Void: ${existing.reason}`,
            voidedAt: now,
            voidedByUserId: authUser.userId,
          })
          .where(eq(transactions.id, trx.id));

        if (trx.customerId) {
          await tx
            .update(customers)
            .set({
              visitCount: sql`GREATEST(0, ${customers.visitCount} - 1)`,
              totalSpent: sql`GREATEST(0, ${customers.totalSpent} - ${trx.total})`,
              stampBalance: sql`GREATEST(0, ${customers.stampBalance} - ${trx.loyaltyStampEarned})`,
              updatedAt: now,
            })
            .where(eq(customers.id, trx.customerId));
        }

        await tx.insert(auditLogs).values({
          tenantId: tenantCtx.tenantId,
          branchId: existing.branchId,
          actorUserId: authUser.userId,
          actorRole: authUser.baseRole,
          action: 'trx_void',
          entityType: 'transaction',
          entityId: trx.id,
          summary: `Void transaksi ${trx.trxNumber} disetujui melalui Remote Approval (${existing.reason}).`,
        });
      }
    }

    // Auto-execute approved Kasbon
    if (decision === 'approved' && existing.requestType === 'kasbon' && existing.payloadJson) {
      const barberId = String(existing.payloadJson.barberId ?? '');
      const amount = Number(existing.payloadJson.amount ?? 0);
      if (barberId && amount > 0) {
        await tx.insert(barberAdjustments).values({
          tenantId: tenantCtx.tenantId,
          branchId: existing.branchId,
          barberId,
          adjDate: now.toISOString().slice(0, 10),
          type: 'kasbon',
          amount,
          note: `Approved Kasbon: ${existing.reason}`,
          approvalStatus: 'approved',
          createdByUserId: authUser.userId,
        });
      }
    }

    if (existing.requestedByUserId) {
      await tx.insert(notifications).values({
        tenantId: tenantCtx.tenantId,
        branchId: existing.branchId,
        recipientUserId: existing.requestedByUserId,
        type: 'approval_result',
        title: `Approval ${decision === 'approved' ? 'Disetujui' : 'Ditolak'} (${existing.requestType})`,
        body: `${reviewer?.name ?? 'Owner'} ${decision === 'approved' ? 'menyetujui' : 'menolak'} pengajuan Anda.${reviewNote ? ` Catatan: ${reviewNote}` : ''}`,
        entityUrl: '/approvals',
      });
    }
  });

  publishTenantEvent(tenantCtx.tenantId, {
    type: 'approval_result',
    branchId: existing.branchId,
    payload: { approvalId, decision, requestType: existing.requestType },
  });

  return c.json({ ok: true, status: decision });
});

// Notifications Inbox (available for all authenticated users in tenant)
export const notificationsRoutes = new Hono<AppEnvHono>();

notificationsRoutes.use('*', authMiddleware, tenantContextMiddleware, subscriptionGuardMiddleware);

notificationsRoutes.get('/', async (c) => {
  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;

  const rows = await db
    .select()
    .from(notifications)
    .where(
      and(
        eq(notifications.tenantId, tenantCtx.tenantId),
        eq(notifications.recipientUserId, authUser.userId),
      ),
    )
    .orderBy(desc(notifications.createdAt))
    .limit(50);

  const unreadCount = rows.filter((n) => !n.isRead).length;
  return c.json({ notifications: rows, unreadCount });
});

notificationsRoutes.post('/read-all', async (c) => {
  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;

  await db
    .update(notifications)
    .set({ isRead: true })
    .where(
      and(
        eq(notifications.tenantId, tenantCtx.tenantId),
        eq(notifications.recipientUserId, authUser.userId),
        eq(notifications.isRead, false),
      ),
    );

  return c.json({ ok: true });
});
