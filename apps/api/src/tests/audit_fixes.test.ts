import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import type { AppDatabase } from '../db/client.js';
import * as schema from '../db/schema/index.js';
import { ensureCoreSchema } from '../db/schemaSql.js';
import { DEMO_OWNER_PASSWORD, seedCoreData } from '../db/seed.js';

describe('Audit Regression Tests — Split Payment Accounting & Cross-Branch Access Isolation', () => {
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

  it('accurately attributes split payment legs in Shift Drawer live totals and Reports byPaymentMethod', async () => {
    const ownerLogin = await app.request('/api/v1/auth/demo-login', { method: 'POST' });
    expect(ownerLogin.status).toBe(200);
    const ownerData = await ownerLogin.json();
    const ownerToken = ownerData.tokens.accessToken as string;
    const branch1Id = ownerData.branches[0].id as string;

    const servicesRes = await app.request(`/api/v1/services?branchId=${branch1Id}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const svcList = (await servicesRes.json()).services as Array<{
      id: string;
      name: string;
      effectivePrice: number;
    }>;
    const adultCut = svcList.find((s) => s.name === 'Potong Rambut Dewasa') ?? svcList[0];

    const barbersRes = await app.request('/api/v1/barbers', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const barberB1 = (await barbersRes.json()).barbers.find(
      (b: { homeBranchId: string }) => b.homeBranchId === branch1Id,
    );

    // 1. Open shift with Rp 200.000 opening cash
    const openShiftRes = await app.request('/api/v1/shifts/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        branchId: branch1Id,
        openingCash: 200000,
      }),
    });
    expect(openShiftRes.status).toBe(201);

    // 2. Checkout 2x Potong Rambut Dewasa (2 x 45.000 = 90.000) via SPLIT: 60.000 Cash + 30.000 QRIS
    const totalExpected = adultCut.effectivePrice * 2;
    const cashPart = 60000;
    const qrisPart = totalExpected - cashPart;
    expect(qrisPart).toBeGreaterThan(0);

    const checkoutRes = await app.request('/api/v1/pos/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        branchId: branch1Id,
        barberId: barberB1.id,
        items: [{ itemType: 'service', itemId: adultCut.id, qty: 2 }],
        paymentMethod: 'split',
        payments: [
          { method: 'cash', amount: cashPart },
          { method: 'qris', amount: qrisPart },
        ],
      }),
    });
    expect(checkoutRes.status).toBe(201);

    // 3. Verify Shift live totals accurately include split Cash & QRIS legs
    const currentShiftRes = await app.request(`/api/v1/shifts/current?branchId=${branch1Id}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(currentShiftRes.status).toBe(200);
    const shiftPayload = await currentShiftRes.json();
    expect(shiftPayload.shift).toBeTruthy();
    expect(shiftPayload.shift.expectedCashSales).toBe(cashPart);
    expect(shiftPayload.shift.totalQris).toBe(qrisPart);
    expect(shiftPayload.shift.totalTransfer).toBe(0);
    expect(shiftPayload.shift.expectedCashDrawer).toBe(200000 + cashPart);

    // 4. Verify Reports Summary attributes split payment legs to cash and qris (not lumped under 'split')
    const today = new Date().toISOString().slice(0, 10);
    const reportRes = await app.request(
      `/api/v1/reports/summary?from=${today}&to=${today}&branchId=${branch1Id}`,
      {
        headers: { Authorization: `Bearer ${ownerToken}` },
      },
    );
    expect(reportRes.status).toBe(200);
    const reportData = await reportRes.json();
    expect(reportData.summary.totalRevenue).toBe(totalExpected);
    const byPm = reportData.byPaymentMethod as Array<{ method: string; revenue: number }>;
    expect(byPm.find((p) => p.method === 'cash')?.revenue).toBe(cashPart);
    expect(byPm.find((p) => p.method === 'qris')?.revenue).toBe(qrisPart);
    expect(byPm.find((p) => p.method === 'split')).toBeUndefined();
  });

  it('blocks same-tenant cashier from reading or writing data on an unassigned branch', async () => {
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
    expect(cashierLogin.status).toBe(200);
    const cashierToken = (await cashierLogin.json()).tokens.accessToken as string;

    const servicesRes = await app.request(`/api/v1/services?branchId=${branch2Id}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const svc1 = (await servicesRes.json()).services[0];

    const barbersRes = await app.request('/api/v1/barbers', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const barberB2 = (await barbersRes.json()).barbers.find(
      (b: { homeBranchId: string }) => b.homeBranchId === branch2Id,
    );

    // 1. Cashier CAN read own branch (branch1) transactions
    const ownTrxRes = await app.request(`/api/v1/pos/transactions?branchId=${branch1Id}`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(ownTrxRes.status).toBe(200);

    // 2. Cashier is BLOCKED (403) from reading branch2 transactions
    const otherTrxRes = await app.request(`/api/v1/pos/transactions?branchId=${branch2Id}`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(otherTrxRes.status).toBe(403);
    expect((await otherTrxRes.json()).error.code).toBe('BRANCH_ACCESS_DENIED');

    // 3. Cashier is BLOCKED (403) from checking branch2 shift
    const otherShiftRes = await app.request(`/api/v1/shifts/current?branchId=${branch2Id}`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(otherShiftRes.status).toBe(403);

    // 4. Cashier is BLOCKED (403) from checking out on branch2
    const otherCheckoutRes = await app.request('/api/v1/pos/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
      body: JSON.stringify({
        branchId: branch2Id,
        barberId: barberB2.id,
        items: [{ itemType: 'service', itemId: svc1.id, qty: 1 }],
        paymentMethod: 'cash',
      }),
    });
    expect(otherCheckoutRes.status).toBe(403);
    expect((await otherCheckoutRes.json()).error.code).toBe('BRANCH_ACCESS_DENIED');

    // 5. Cashier is BLOCKED (403) from recording expense on branch2
    const otherExpenseRes = await app.request('/api/v1/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
      body: JSON.stringify({
        branchId: branch2Id,
        category: 'kebersihan',
        title: 'Tes cross-branch',
        amount: 15000,
        paymentMethod: 'cash',
      }),
    });
    expect(otherExpenseRes.status).toBe(403);
  });

  it('persists Loyalty Stamp settings, computes customer detail stats & adjusts stamps manually', async () => {
    const ownerLogin = await app.request('/api/v1/auth/demo-login', { method: 'POST' });
    const ownerData = await ownerLogin.json();
    const ownerToken = ownerData.tokens.accessToken as string;
    const branch1Id = ownerData.branches[0].id as string;

    // 1. Update loyalty settings
    const putRes = await app.request('/api/v1/customers/loyalty-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        enabled: true,
        targetStamps: 6,
        rewardType: 'discount_amount',
        rewardValue: 25000,
        minTransaction: 30000,
        followupTemplate: 'Halo {nama}, poin kamu {poin}/{target} di {toko}!',
      }),
    });
    expect(putRes.status).toBe(200);
    const putData = await putRes.json();
    expect(putData.loyaltySettings.targetStamps).toBe(6);
    expect(putData.loyaltySettings.rewardValue).toBe(25000);

    // 2. Fetch customers list and verify loyaltySettings included
    const listRes = await app.request(`/api/v1/customers?branchId=${branch1Id}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(listRes.status).toBe(200);
    const listData = await listRes.json();
    expect(listData.loyaltySettings.targetStamps).toBe(6);
    const cust = listData.customers[0];

    // 3. Adjust stamps +1 and inspect customer detail
    const adjRes = await app.request(`/api/v1/customers/${cust.id}/adjust-stamps`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ delta: 1, branchId: branch1Id }),
    });
    expect(adjRes.status).toBe(200);
    expect((await adjRes.json()).stampBalance).toBe(cust.stampBalance + 1);

    const detailRes = await app.request(`/api/v1/customers/${cust.id}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(detailRes.status).toBe(200);
    const detailData = await detailRes.json();
    expect(detailData.customer.stampBalance).toBe(cust.stampBalance + 1);
    expect(detailData.loyaltySettings.targetStamps).toBe(6);
  });
});
