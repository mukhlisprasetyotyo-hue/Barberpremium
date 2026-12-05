import { and, desc, eq, gte } from 'drizzle-orm';
import { Hono } from 'hono';
import { auditLogs, branches } from '../../db/schema/index.js';
import type { AppEnvHono } from '../../middlewares/context.js';
import {
  authMiddleware,
  featureGateMiddleware,
  rbacMiddleware,
  subscriptionGuardMiddleware,
  tenantContextMiddleware,
} from '../../middlewares/guards.js';

export const auditRoutes = new Hono<AppEnvHono>();

auditRoutes.use('*', authMiddleware, tenantContextMiddleware, subscriptionGuardMiddleware);

auditRoutes.get('/', rbacMiddleware('audit.read'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const branchId = c.req.query('branchId');
  const action = c.req.query('action');

  const conditions = [eq(auditLogs.tenantId, tenantCtx.tenantId)];
  if (branchId) conditions.push(eq(auditLogs.branchId, branchId));
  if (action) conditions.push(eq(auditLogs.action, action));

  // Enforce plan audit retention window (30 days Basic, 365 days Bisnis, -1 unlimited Enterprise)
  const retentionDays = tenantCtx.subscription.effectiveLimits.audit_retention_days;
  if (retentionDays !== -1) {
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    conditions.push(gte(auditLogs.createdAt, cutoff));
  }

  const rows = await db
    .select({
      log: auditLogs,
      branchName: branches.name,
    })
    .from(auditLogs)
    .leftJoin(branches, eq(branches.id, auditLogs.branchId))
    .where(and(...conditions))
    .orderBy(desc(auditLogs.createdAt))
    .limit(150);

  return c.json({
    logs: rows.map((r) => ({ ...r.log, branchName: r.branchName })),
    retentionDays,
  });
});

// Enterprise Full Audit Log CSV Export
auditRoutes.get(
  '/export',
  rbacMiddleware('audit.read'),
  featureGateMiddleware('audit_export'),
  async (c) => {
    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;

    const rows = await db
      .select({ log: auditLogs, branchName: branches.name })
      .from(auditLogs)
      .leftJoin(branches, eq(branches.id, auditLogs.branchId))
      .where(eq(auditLogs.tenantId, tenantCtx.tenantId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(5000);

    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [
      'Waktu,Role,Cabang,Aksi,Ringkasan',
      ...rows.map((r) =>
        [
          esc(r.log.createdAt.toISOString()),
          esc(r.log.actorRole),
          esc(r.branchName ?? '-'),
          esc(r.log.action),
          esc(r.log.summary),
        ].join(','),
      ),
    ];

    const csv = `\uFEFF${lines.join('\n')}`;
    return c.text(csv, 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="barbersuite-audit-log.csv"',
    });
  },
);
