import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import type { AppDatabase } from '../db/client.js';
import * as schema from '../db/schema/index.js';
import { auditLogs, branches } from '../db/schema/index.js';
import { ensureCoreSchema } from '../db/schemaSql.js';
import { seedCoreData } from '../db/seed.js';

describe('Sprint 1.2 — Super Admin Panel, Manual Billing SaaS, Soft-Lock Downgrade & Impersonation', () => {
  let pglite: PGlite;
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>;
  let superAdminToken: string;

  beforeAll(async () => {
    pglite = new PGlite();
    db = drizzlePglite(pglite, { schema }) as unknown as AppDatabase;
    await ensureCoreSchema(db);
    await seedCoreData(db);

    app = createApp(db);

    const saRes = await app.request('/api/v1/superadmin/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@barbersuite.id',
        password: 'AdminBarberSuite#2026',
      }),
    });
    expect(saRes.status).toBe(200);
    superAdminToken = (await saRes.json()).accessToken;
  });

  afterAll(async () => {
    await pglite.close();
  });

  it('completes full manual billing lifecycle: create invoice -> WA link -> Super Admin approve -> active subscription', async () => {
    // 1. Register new tenant
    const regRes = await app.request('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brandName: 'Gentleman Cuts',
        ownerName: 'Dika Pratama',
        ownerPhone: '081355556666',
        email: 'dika@gentlemancuts.id',
        password: 'PasswordKuat123!',
      }),
    });
    expect(regRes.status).toBe(201);
    const regData = await regRes.json();
    const ownerToken = regData.tokens.accessToken as string;
    const tenantId = regData.tenant.id as string;

    // 2. Super Admin updates billing settings (WA & bank)
    const setRes = await app.request('/api/v1/superadmin/settings/billing', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`,
      },
      body: JSON.stringify({
        adminWhatsapp: '081299998888',
        bankAccounts: ['BCA 8888777766 a.n. BarberSuite SaaS'],
        trialDays: 14,
        gracePeriodDays: 3,
      }),
    });
    expect(setRes.status).toBe(200);

    // 3. Owner creates manual invoice for Bisnis Monthly + 2 addon branches (299.000 + 2 * 75.000 = 449.000)
    const invRes = await app.request('/api/v1/billing/invoices', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        planCode: 'business',
        billingCycle: 'monthly',
        addonBranchesCount: 2,
      }),
    });
    expect(invRes.status).toBe(201);
    const invData = await invRes.json();
    expect(invData.invoice.amount).toBe(449000);
    expect(invData.invoice.status).toBe('pending');
    expect(invData.invoice.whatsappUrl).toContain('https://wa.me/6281299998888?text=');

    // 4. Owner clicks WhatsApp confirmation link (marks wa_sent_at)
    const waRes = await app.request(
      `/api/v1/billing/invoices/${invData.invoice.id}/mark-wa-sent`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}` },
      },
    );
    expect(waRes.status).toBe(200);
    expect((await waRes.json()).waSentAt).toBeTruthy();

    // 5. Super Admin approves invoice
    const approveRes = await app.request(
      `/api/v1/superadmin/invoices/${invData.invoice.id}/approve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${superAdminToken}`,
        },
        body: JSON.stringify({ notes: 'Transfer BCA terverifikasi' }),
      },
    );
    expect(approveRes.status).toBe(200);

    // 6. Owner /auth/me reflects active Bisnis plan with 5 + 2 = 7 max branches
    const meRes = await app.request('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(meRes.status).toBe(200);
    const meData = await meRes.json();
    expect(meData.subscription.status).toBe('active');
    expect(meData.subscription.planCode).toBe('business');
    expect(meData.subscription.addonBranchesCount).toBe(2);
    expect(meData.subscription.effectiveLimits.max_branches).toBe(7);

    // 7. Super Admin dashboard reflects active tenant & revenue
    const dashRes = await app.request('/api/v1/superadmin/dashboard', {
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    expect(dashRes.status).toBe(200);
    const dashData = await dashRes.json();
    expect(dashData.kpis.totalRevenueAllTime).toBeGreaterThanOrEqual(449000);

    // Verify audit log written
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.tenantId, tenantId));
    expect(logs.some((l) => l.action === 'billing_invoice_approved')).toBe(true);
  });

  it('rejects a pending invoice with reason', async () => {
    const demoLogin = await app.request('/api/v1/auth/demo-login', { method: 'POST' });
    const ownerToken = (await demoLogin.json()).tokens.accessToken as string;

    const invRes = await app.request('/api/v1/billing/invoices', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ planCode: 'enterprise', billingCycle: 'yearly' }),
    });
    const invId = (await invRes.json()).invoice.id as string;

    const rejectRes = await app.request(`/api/v1/superadmin/invoices/${invId}/reject`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`,
      },
      body: JSON.stringify({ reason: 'Mutasi transfer belum masuk rekening' }),
    });
    expect(rejectRes.status).toBe(200);
    expect((await rejectRes.json()).status).toBe('rejected');
  });

  it('soft-locks excess branches on downgrade without deleting data, and restores on upgrade', async () => {
    // Register tenant & add 2 extra branches (total 3 branches)
    const regRes = await app.request('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brandName: 'Multi Branch Barber',
        ownerName: 'Raka',
        ownerPhone: '08177778888',
        email: 'raka@multibranch.id',
        password: 'PasswordKuat123!',
      }),
    });
    const { tenant } = await regRes.json();

    await db.insert(branches).values([
      {
        tenantId: tenant.id,
        code: 'CBG02',
        name: 'Cabang 2',
        slug: 'multi-branch-cbg2',
      },
      {
        tenantId: tenant.id,
        code: 'CBG03',
        name: 'Cabang 3',
        slug: 'multi-branch-cbg3',
      },
    ]);

    // Super Admin downgrades tenant to Basic (max 1 branch)
    const downRes = await app.request(
      `/api/v1/superadmin/tenants/${tenant.id}/subscription`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${superAdminToken}`,
        },
        body: JSON.stringify({ planCode: 'basic', status: 'active' }),
      },
    );
    expect(downRes.status).toBe(200);
    const downData = await downRes.json();
    expect(downData.reconciliation.archivedIds).toHaveLength(2);

    // All 3 branches still exist in DB; 1 active, 2 archived read-only
    const allAfterDown = await db
      .select()
      .from(branches)
      .where(eq(branches.tenantId, tenant.id));
    expect(allAfterDown).toHaveLength(3);
    expect(allAfterDown.filter((b) => !b.isArchivedByPlan)).toHaveLength(1);
    expect(allAfterDown.filter((b) => b.isArchivedByPlan)).toHaveLength(2);

    // Upgrade back to Bisnis (max 5 branches) -> both archived branches restored automatically
    const upRes = await app.request(
      `/api/v1/superadmin/tenants/${tenant.id}/subscription`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${superAdminToken}`,
        },
        body: JSON.stringify({ planCode: 'business', status: 'active' }),
      },
    );
    expect(upRes.status).toBe(200);
    expect((await upRes.json()).reconciliation.restoredIds).toHaveLength(2);
  });

  it('supports Super Admin read-only impersonation with audit trail and dynamic plan editing', async () => {
    // Get Demo tenant ID
    const listRes = await app.request('/api/v1/superadmin/tenants', {
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    expect(listRes.status).toBe(200);
    const { tenants: tenantList } = await listRes.json();
    const demoTenant = tenantList.find((t: { isDemo: boolean }) => t.isDemo);
    expect(demoTenant).toBeTruthy();

    // Impersonate demo tenant
    const impRes = await app.request(
      `/api/v1/superadmin/tenants/${demoTenant.id}/impersonate`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${superAdminToken}` },
      },
    );
    expect(impRes.status).toBe(200);
    const impData = await impRes.json();
    expect(impData.readOnly).toBe(true);

    // GET /auth/me works and flags impersonation.active = true
    const meRes = await app.request('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${impData.accessToken}` },
    });
    expect(meRes.status).toBe(200);
    expect((await meRes.json()).impersonation.active).toBe(true);

    // Write attempt with impersonation token is blocked with 403 IMPERSONATION_READ_ONLY
    const blockedWrite = await app.request('/api/v1/billing/invoices', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${impData.accessToken}`,
      },
      body: JSON.stringify({ planCode: 'basic', billingCycle: 'monthly' }),
    });
    expect(blockedWrite.status).toBe(403);
    expect((await blockedWrite.json()).error.code).toBe('IMPERSONATION_READ_ONLY');

    // Update a plan dynamically
    const plansRes = await app.request('/api/v1/superadmin/plans', {
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    const basicPlan = (await plansRes.json()).plans.find(
      (p: { code: string }) => p.code === 'basic',
    );
    const patchPlan = await app.request(`/api/v1/superadmin/plans/${basicPlan.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`,
      },
      body: JSON.stringify({ priceMonthly: 119000 }),
    });
    expect(patchPlan.status).toBe(200);
    expect((await patchPlan.json()).plan.priceMonthly).toBe(119000);
  });
});
