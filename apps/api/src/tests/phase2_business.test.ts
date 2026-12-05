import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import type { AppDatabase } from '../db/client.js';
import * as schema from '../db/schema/index.js';
import { ensureCoreSchema } from '../db/schemaSql.js';
import { DEMO_OWNER_PASSWORD, seedCoreData } from '../db/seed.js';

describe('Tahap 2 — Full Paket Bisnis (Inventory, Split Payment, Packages, Barber Portal + GPS Attendance, Online Booking + Anti-Spam, TV Display)', () => {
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

  it('deducts & reverts branch inventory on POS sale/void, supports restock/opname and split payment', async () => {
    const login = await app.request('/api/v1/auth/demo-login', { method: 'POST' });
    const data = await login.json();
    const token = data.tokens.accessToken as string;
    const branch1 = data.branches[0].id as string;

    // Inventory list shows seeded product with qty 12
    const invBefore = await app.request(`/api/v1/inventory?branchId=${branch1}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(invBefore.status).toBe(200);
    const prod = (await invBefore.json()).items[0];
    expect(prod.qtyOnHand).toBe(12);

    // Restock +3 -> 15
    const restock = await app.request('/api/v1/inventory/restock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ branchId: branch1, productId: prod.id, qtyAdded: 3 }),
    });
    expect(restock.status).toBe(200);
    expect((await restock.json()).qtyOnHand).toBe(15);

    // Opname to 10
    const opname = await app.request('/api/v1/inventory/opname', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ branchId: branch1, productId: prod.id, actualQty: 10 }),
    });
    expect(opname.status).toBe(200);

    // Split payment POS checkout buying 2 units of product
    const barbersRes = await app.request(`/api/v1/barbers?branchId=${branch1}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const barber = (await barbersRes.json()).barbers[0];
    const totalExpected = prod.sellPrice * 2;

    const checkout = await app.request('/api/v1/pos/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        branchId: branch1,
        barberId: barber.id,
        items: [{ itemType: 'product', itemId: prod.id, qty: 2 }],
        paymentMethod: 'split',
        payments: [
          { method: 'cash', amount: 50000 },
          { method: 'qris', amount: totalExpected - 50000 },
        ],
      }),
    });
    expect(checkout.status).toBe(201);
    const trx = (await checkout.json()).transaction;

    // Stock deducted from 10 -> 8
    const invAfterSale = await app.request(`/api/v1/inventory?branchId=${branch1}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const updatedProd = (await invAfterSale.json()).items.find((p: { id: string }) => p.id === prod.id);
    expect(updatedProd.qtyOnHand).toBe(8);

    // Void reverts stock 8 -> 10
    const voidRes = await app.request(`/api/v1/pos/transactions/${trx.id}/void`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ reason: 'Batal beli pomade' }),
    });
    expect(voidRes.status).toBe(200);

    const invAfterVoid = await app.request(`/api/v1/inventory?branchId=${branch1}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const revertedProd = (await invAfterVoid.json()).items.find((p: { id: string }) => p.id === prod.id);
    expect(revertedProd.qtyOnHand).toBe(10);
  });

  it('sells & redeems branch bundling packages and blocks cross-branch package creation on Bisnis plan', async () => {
    const login = await app.request('/api/v1/auth/demo-login', { method: 'POST' });
    const { tokens, branches } = await login.json();
    const token = tokens.accessToken as string;
    const branch1 = branches[0].id as string;

    // Creating cross-branch package (branchId = null) blocked on Bisnis (Enterprise only)
    const crossBlocked = await app.request('/api/v1/packages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'All Branch VIP', price: 300000, quotaVisits: 6 }),
    });
    expect(crossBlocked.status).toBe(403);

    // Fetch seeded branch package & customer, sell and redeem 1 visit
    const pkgList = await app.request(`/api/v1/packages?branchId=${branch1}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const pkg = (await pkgList.json()).packages[0];

    const custList = await app.request('/api/v1/customers', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const cust = (await custList.json()).customers[0];

    const sell = await app.request('/api/v1/packages/sell', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ branchId: branch1, customerId: cust.id, packageId: pkg.id }),
    });
    expect(sell.status).toBe(201);
    const cp = (await sell.json()).customerPackage;
    expect(cp.remainingVisits).toBe(4);

    const redeem = await app.request(`/api/v1/packages/customer/${cp.id}/redeem`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'X-Branch-Id': branch1 },
    });
    expect(redeem.status).toBe(200);
    expect((await redeem.json()).customerPackage.remainingVisits).toBe(3);
  });

  it('supports Barber Self-Service Portal + GPS Geofencing Clock-In/Out and Public Online Booking (with anti-spam limit) + TV Display', async () => {
    // 1. Barber Portal login (Bang Roni)
    const barberLogin = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'roni.barber@barbersuite.id',
        password: DEMO_OWNER_PASSWORD,
      }),
    });
    expect(barberLogin.status).toBe(200);
    const { tokens: bTokens, branches: bBranches } = await barberLogin.json();
    const barberToken = bTokens.accessToken as string;
    const branchId = bBranches[0].id as string;

    // Clock-in within geofence of Kemang (-6.2607, 106.8133)
    const clockIn = await app.request('/api/v1/barber-portal/clock-in', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${barberToken}` },
      body: JSON.stringify({
        branchId,
        latitude: -6.2608,
        longitude: 106.8134,
        photoDataUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4',
      }),
    });
    expect(clockIn.status).toBe(201);
    expect((await clockIn.json()).withinGeofence).toBe(true);

    // Barber portal summary works
    const portalMe = await app.request('/api/v1/barber-portal/me', {
      headers: { Authorization: `Bearer ${barberToken}` },
    });
    expect(portalMe.status).toBe(200);
    expect((await portalMe.json()).todayAttendance).toBeTruthy();

    // Clock-out
    const clockOut = await app.request('/api/v1/barber-portal/clock-out', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${barberToken}` },
      body: JSON.stringify({}),
    });
    expect(clockOut.status).toBe(200);

    // 2. Public Online Booking for `demo-kemang` + Anti-Spam max 2 bookings/phone/day
    const today = new Date().toISOString().slice(0, 10);
    const pubInfo = await app.request(`/api/v1/public/book/demo-kemang?date=${today}`);
    expect(pubInfo.status).toBe(200);
    const pubData = await pubInfo.json();
    const svcId = pubData.services[0].id as string;

    const bk1 = await app.request('/api/v1/public/book/demo-kemang', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Gilang Booking 1',
        customerPhone: '081255551111',
        serviceId: svcId,
        bookingDate: today,
        slotTime: '14:00',
      }),
    });
    expect(bk1.status).toBe(201);

    const bk2 = await app.request('/api/v1/public/book/demo-kemang', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Gilang Booking 2',
        customerPhone: '081255551111',
        serviceId: svcId,
        bookingDate: today,
        slotTime: '15:00',
      }),
    });
    expect(bk2.status).toBe(201);

    // 3rd active booking same phone same day blocked with 429 BOOKING_LIMIT_EXCEEDED!
    const bk3 = await app.request('/api/v1/public/book/demo-kemang', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Gilang Spam 3',
        customerPhone: '6281255551111',
        serviceId: svcId,
        bookingDate: today,
        slotTime: '16:00',
      }),
    });
    expect(bk3.status).toBe(429);
    expect((await bk3.json()).error.code).toBe('BOOKING_LIMIT_EXCEEDED');

    // 3. TV Queue Display endpoint returns waiting list
    const tvRes = await app.request('/api/v1/public/tv/demo-kemang');
    expect(tvRes.status).toBe(200);
    const tvData = await tvRes.json();
    expect(tvData.waitingList.length).toBeGreaterThanOrEqual(2);
  });
});
