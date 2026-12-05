import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import type { AppDatabase } from '../db/client.js';
import * as schema from '../db/schema/index.js';
import { plans, subscriptions } from '../db/schema/index.js';
import { ensureCoreSchema } from '../db/schemaSql.js';
import { DEMO_OWNER_PASSWORD, seedCoreData } from '../db/seed.js';

describe('Sprint 1.5 — Barber Payroll Settlement, Multi-Branch Consolidation Reports & Remote Approvals', () => {
  let pglite: PGlite;
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    pglite = new PGlite();
    db = drizzlePglite(pglite, { schema }) as unknown as AppDatabase;
    await ensureCoreSchema(db);
    await seedCoreData(db);
    app = createApp(db);
  });

  afterAll(async () => {
    await pglite.close();
  });

  it('computes multi-branch consolidated reports, barber payroll with kasbon/bonus & settlement expense, and executes remote void approval', async () => {
    const ownerLogin = await app.request('/api/v1/auth/demo-login', { method: 'POST' });
    const ownerData = await ownerLogin.json();
    const ownerToken = ownerData.tokens.accessToken as string;
    const branch1Id = ownerData.branches[0].id as string;
    const branch2Id = ownerData.branches[1].id as string;

    const cashierLogin = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'kasir.demo@barbersuite.id',
        password: DEMO_OWNER_PASSWORD,
      }),
    });
    const cashierToken = (await cashierLogin.json()).tokens.accessToken as string;

    const servicesRes = await app.request(`/api/v1/services?branchId=${branch1Id}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const svcList = (await servicesRes.json()).services as Array<{ id: string; name: string }>;
    const svc1 = svcList.find((s) => s.name === 'Potong Rambut Dewasa') ?? svcList[0];

    const barbersRes = await app.request('/api/v1/barbers', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const allBarbers = (await barbersRes.json()).barbers;
    const barberB1 = allBarbers.find((b: { homeBranchId: string }) => b.homeBranchId === branch1Id);
    const barberB2 = allBarbers.find((b: { homeBranchId: string }) => b.homeBranchId === branch2Id);

    // 1. Checkout in Branch 1 and Branch 2
    const trx1Res = await app.request('/api/v1/pos/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
      body: JSON.stringify({
        branchId: branch1Id,
        barberId: barberB1.id,
        items: [{ itemType: 'service', itemId: svc1.id, qty: 2 }],
        paymentMethod: 'qris',
      }),
    });
    expect(trx1Res.status).toBe(201);
    const trx1 = (await trx1Res.json()).transaction;

    const trx2Res = await app.request('/api/v1/pos/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        branchId: branch2Id,
        barberId: barberB2.id,
        items: [{ itemType: 'service', itemId: svc1.id, qty: 1 }],
        paymentMethod: 'cash',
      }),
    });
    expect(trx2Res.status).toBe(201);

    // 2. Consolidated Multi-Branch Report shows both branches ranked
    const today = new Date().toISOString().slice(0, 10);
    const consRes = await app.request(`/api/v1/reports/consolidated?from=${today}&to=${today}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(consRes.status).toBe(200);
    const consData = await consRes.json();
    expect(consData.branches).toHaveLength(2);
    expect(consData.totals.trxCount).toBe(2);
    expect(consData.totals.revenue).toBe(trx1.total + 50000); // branch2 has 50k override

    // 3. Record kasbon Rp 100.000 & bonus Rp 50.000 for barberB1, then settle payroll
    const kasbonRes = await app.request('/api/v1/payroll/adjustments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        barberId: barberB1.id,
        branchId: branch1Id,
        type: 'kasbon',
        amount: 100000,
        note: 'Kasbon minggu 1',
      }),
    });
    expect(kasbonRes.status).toBe(201);

    const bonusRes = await app.request('/api/v1/payroll/adjustments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        barberId: barberB1.id,
        branchId: branch1Id,
        type: 'bonus',
        amount: 50000,
        note: 'Bonus kerajinan',
      }),
    });
    expect(bonusRes.status).toBe(201);

    const settleRes = await app.request('/api/v1/payroll/settlements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        barberId: barberB1.id,
        branchId: branch1Id,
        periodFrom: today,
        periodTo: today,
        includeBaseSalary: true,
        recordAsExpense: true,
        paymentMethod: 'transfer',
      }),
    });
    expect(settleRes.status).toBe(201);
    const { settlement } = await settleRes.json();
    expect(settlement.kasbonTotal).toBe(100000);
    expect(settlement.bonusTotal).toBe(50000);
    expect(settlement.netPayout).toBe(
      barberB1.baseSalary + trx1.barberCommissionAmount + 50000 - 100000,
    );

    // Verify expense gaji_komisi created automatically
    const reportAfter = await app.request(`/api/v1/reports/summary?from=${today}&to=${today}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect((await reportAfter.json()).summary.totalExpenses).toBe(settlement.netPayout);

    // 4. Remote In-App Approval: Cashier requests Void for trx1 -> Owner gets notification -> Owner approves -> trx1 automatically becomes VOID!
    const reqApproval = await app.request('/api/v1/approvals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
      body: JSON.stringify({
        branchId: branch1Id,
        requestType: 'void_trx',
        entityType: 'transaction',
        entityId: trx1.id,
        reason: 'Double input layanan oleh kasir',
      }),
    });
    expect(reqApproval.status).toBe(201);
    const approvalId = (await reqApproval.json()).approval.id as string;

    const notifRes = await app.request('/api/v1/notifications', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(notifRes.status).toBe(200);
    expect((await notifRes.json()).unreadCount).toBeGreaterThanOrEqual(1);

    const reviewRes = await app.request(`/api/v1/approvals/${approvalId}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ decision: 'approved', reviewNote: 'ACC dari HP Owner' }),
    });
    expect(reviewRes.status).toBe(200);

    // Check trx1 is now void
    const trxDetailRes = await app.request(`/api/v1/pos/transactions/${trx1.id}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect((await trxDetailRes.json()).transaction.status).toBe('void');
  });

  it('blocks multi-branch consolidation and payroll on Basic plan with 403 FEATURE_UPGRADE_REQUIRED', async () => {
    const reg = await app.request('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brandName: 'Solo Basic Shop',
        ownerName: 'Tono',
        ownerPhone: '081233399988',
        email: 'tono@solobasic.id',
        password: 'PasswordKuat123!',
      }),
    });
    const { tokens, tenant } = await reg.json();
    const [basicPlan] = await db.select().from(plans).where(eq(plans.code, 'basic')).limit(1);
    await db
      .update(subscriptions)
      .set({ planId: basicPlan.id, status: 'active', currentPeriodEnd: new Date(Date.now() + 86400000) })
      .where(eq(subscriptions.tenantId, tenant.id));

    const consBlocked = await app.request('/api/v1/reports/consolidated', {
      headers: { Authorization: `Bearer ${tokens.accessToken}` },
    });
    expect(consBlocked.status).toBe(403);
    expect((await consBlocked.json()).error.code).toBe('FEATURE_UPGRADE_REQUIRED');

    const payrollBlocked = await app.request('/api/v1/payroll/summary', {
      headers: { Authorization: `Bearer ${tokens.accessToken}` },
    });
    expect(payrollBlocked.status).toBe(403);
    expect((await payrollBlocked.json()).error.code).toBe('FEATURE_UPGRADE_REQUIRED');
  });
});
