import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import type { AppDatabase } from '../db/client.js';
import * as schema from '../db/schema/index.js';
import { ensureCoreSchema } from '../db/schemaSql.js';
import { DEMO_OWNER_PASSWORD, seedCoreData } from '../db/seed.js';

describe('Sprint 1.4 — POS Checkout, Atomic Numbering, Shifts, Expenses, Void & Audit Log', () => {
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

  it('runs complete POS lifecycle: open shift -> multi-item checkout -> offline idempotency -> cash expense -> close shift variance -> void & audit', async () => {
    // 1. Login as Demo Owner & Demo Cashier
    const ownerLogin = await app.request('/api/v1/auth/demo-login', { method: 'POST' });
    const ownerData = await ownerLogin.json();
    const ownerToken = ownerData.tokens.accessToken as string;
    const branch1Id = ownerData.branches[0].id as string;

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

    // Fetch seeded service, product, barber, customer
    const svcRes = await app.request(`/api/v1/services?branchId=${branch1Id}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const service1 = (await svcRes.json()).services[0];

    const prodRes = await app.request('/api/v1/products', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const product1 = (await prodRes.json()).products[0];

    const barberRes = await app.request(`/api/v1/barbers?branchId=${branch1Id}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const barber1 = (await barberRes.json()).barbers[0];

    const custRes = await app.request('/api/v1/customers', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const customer1 = (await custRes.json()).customers[0];

    // 2. Open Cash Shift with Rp 200.000 modal awal
    const openShiftRes = await app.request('/api/v1/shifts/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
      body: JSON.stringify({ branchId: branch1Id, openingCash: 200000 }),
    });
    expect(openShiftRes.status).toBe(201);
    const shiftId = (await openShiftRes.json()).shift.id as string;

    // 3. POS Checkout #1 (cash: 1 service + 1 product, discount Rp 10.000, clientOfflineId)
    const expectedSubtotal = service1.effectivePrice + product1.sellPrice;
    const expectedTotal = expectedSubtotal - 10000;

    const checkout1 = await app.request('/api/v1/pos/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
      body: JSON.stringify({
        branchId: branch1Id,
        barberId: barber1.id,
        customerId: customer1.id,
        items: [
          { itemType: 'service', itemId: service1.id, qty: 1 },
          { itemType: 'product', itemId: product1.id, qty: 1 },
        ],
        discountType: 'amount',
        discountValue: 10000,
        paymentMethod: 'cash',
        cashReceived: 150000,
        clientOfflineId: 'offline-uuid-001',
      }),
    });
    expect(checkout1.status).toBe(201);
    const trx1Data = await checkout1.json();
    expect(trx1Data.transaction.trxNumber).toMatch(/^TRX-PST01-\d{8}-0001$/);
    expect(trx1Data.transaction.total).toBe(expectedTotal);
    expect(trx1Data.transaction.cashChange).toBe(150000 - expectedTotal);
    expect(trx1Data.transaction.barberCommissionAmount).toBeGreaterThan(0);
    expect(trx1Data.whatsappReceiptUrl).toContain('https://wa.me/62');

    // 4. Offline idempotency replay returns same transaction without duplicating
    const replay = await app.request('/api/v1/pos/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
      body: JSON.stringify({
        branchId: branch1Id,
        barberId: barber1.id,
        items: [{ itemType: 'service', itemId: service1.id, qty: 1 }],
        paymentMethod: 'cash',
        cashReceived: 100000,
        clientOfflineId: 'offline-uuid-001',
      }),
    });
    expect(replay.status).toBe(200);
    const replayData = await replay.json();
    expect(replayData.deduplicated).toBe(true);
    expect(replayData.transaction.id).toBe(trx1Data.transaction.id);

    // 5. Record cash operational expense Rp 25.000 (links automatically to active shift)
    const expRes = await app.request('/api/v1/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
      body: JSON.stringify({
        branchId: branch1Id,
        category: 'kebersihan',
        title: 'Beli Tisu Leher & Alkohol',
        amount: 25000,
        paymentMethod: 'cash',
      }),
    });
    expect(expRes.status).toBe(201);

    // 6. Close Shift with Rp 5.000 shortage -> verifies expected drawer & variance
    const expectedDrawer = 200000 + expectedTotal - 25000;
    const closeRes = await app.request(`/api/v1/shifts/${shiftId}/close`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
      body: JSON.stringify({ actualCashCounted: expectedDrawer - 5000 }),
    });
    expect(closeRes.status).toBe(200);
    const closedData = await closeRes.json();
    expect(closedData.shift.expectedCashDrawer).toBe(expectedDrawer);
    expect(closedData.shift.cashVariance).toBe(-5000);
    expect(closedData.whatsappClosingUrl).toContain('https://wa.me/62');

    // 7. Cashier cannot void transaction (403), Owner CAN void (200)
    const cashierVoid = await app.request(
      `/api/v1/pos/transactions/${trx1Data.transaction.id}/void`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
        body: JSON.stringify({ reason: 'Salah input layanan' }),
      },
    );
    expect(cashierVoid.status).toBe(403);

    const ownerVoid = await app.request(
      `/api/v1/pos/transactions/${trx1Data.transaction.id}/void`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ reason: 'Pelanggan batal potong' }),
      },
    );
    expect(ownerVoid.status).toBe(200);

    // 8. Audit log records both shift_close_variance and trx_void
    const auditRes = await app.request('/api/v1/audit', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(auditRes.status).toBe(200);
    const auditActions = (await auditRes.json()).logs.map((l: { action: string }) => l.action);
    expect(auditActions).toContain('shift_close_variance');
    expect(auditActions).toContain('trx_void');
  });
});
