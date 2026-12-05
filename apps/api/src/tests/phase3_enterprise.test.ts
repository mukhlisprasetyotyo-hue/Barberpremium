import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import type { AppDatabase } from '../db/client.js';
import * as schema from '../db/schema/index.js';
import { plans, subscriptions } from '../db/schema/index.js';
import { ensureCoreSchema } from '../db/schemaSql.js';
import { seedCoreData } from '../db/seed.js';

describe('Tahap 3 — Full Paket Enterprise (Roaming, Custom Roles, Stock Transfer, Consumables HPP, Cross-Branch Loyalty, Custom Domain & Audit Export)', () => {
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

  it('blocks Enterprise features on Bisnis plan, then unlocks all 6 Enterprise pillars after upgrade', async () => {
    const login = await app.request('/api/v1/auth/demo-login', { method: 'POST' });
    const data = await login.json();
    const token = data.tokens.accessToken as string;
    const tenantId = data.user.tenantId as string;
    const branch1 = data.branches[0].id as string;
    const branch2 = data.branches[1].id as string;

    // On Bisnis plan -> Enterprise endpoints blocked with 403 FEATURE_UPGRADE_REQUIRED
    const blockedTransfer = await app.request('/api/v1/enterprise/transfers', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(blockedTransfer.status).toBe(403);
    expect((await blockedTransfer.json()).error.code).toBe('FEATURE_UPGRADE_REQUIRED');

    const blockedAuditCsv = await app.request('/api/v1/audit/export', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(blockedAuditCsv.status).toBe(403);

    // Upgrade Demo tenant to Enterprise
    const [entPlan] = await db.select().from(plans).where(eq(plans.code, 'enterprise')).limit(1);
    await db
      .update(subscriptions)
      .set({ planId: entPlan.id, status: 'active' })
      .where(eq(subscriptions.tenantId, tenantId));

    const today = new Date().toISOString().slice(0, 10);

    // 1. Barber Roaming: assign Branch 1 barber to roam at Branch 2
    const b1Barbers = await app.request(`/api/v1/barbers?branchId=${branch1}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const barberFromB1 = (await b1Barbers.json()).barbers[0];

    const roamCreate = await app.request('/api/v1/enterprise/roaming', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        barberId: barberFromB1.id,
        branchId: branch2,
        validFrom: today,
        validTo: today,
      }),
    });
    expect(roamCreate.status).toBe(201);

    const b2Barbers = await app.request(`/api/v1/barbers?branchId=${branch2}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const roamingFound = (await b2Barbers.json()).barbers.find(
      (b: { id: string; isRoaming: boolean }) => b.id === barberFromB1.id && b.isRoaming,
    );
    expect(roamingFound).toBeTruthy();

    // 2. Custom Roles
    const roleRes = await app.request('/api/v1/enterprise/roles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Supervisor Area',
        permissions: ['reports.consolidated', 'inventory.manage', 'approvals.review'],
      }),
    });
    expect(roleRes.status).toBe(201);

    // 3. Stock Transfer: Branch 1 (12) -> Branch 2 (4), send 5 -> B1=7, receive -> B2=9
    const inv1 = await app.request(`/api/v1/inventory?branchId=${branch1}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const prod = (await inv1.json()).items[0];

    const tfCreate = await app.request('/api/v1/enterprise/transfers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        fromBranchId: branch1,
        toBranchId: branch2,
        items: [{ productId: prod.id, qtySent: 5 }],
      }),
    });
    expect(tfCreate.status).toBe(201);
    const tfId = (await tfCreate.json()).transfer.id as string;

    const tfReceive = await app.request(`/api/v1/enterprise/transfers/${tfId}/receive`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(tfReceive.status).toBe(200);

    const inv1After = await app.request(`/api/v1/inventory?branchId=${branch1}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const inv2After = await app.request(`/api/v1/inventory?branchId=${branch2}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect((await inv1After.json()).items.find((i: { id: string }) => i.id === prod.id).qtyOnHand).toBe(7);
    expect((await inv2After.json()).items.find((i: { id: string }) => i.id === prod.id).qtyOnHand).toBe(9);

    // 4. Consumables / HPP: map 2 units of prod per service -> POS checkout deducts 2 from Branch 1 (7 -> 5)
    const svcRes = await app.request(`/api/v1/services?branchId=${branch1}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const svc = (await svcRes.json()).services[0];

    const mapRes = await app.request('/api/v1/enterprise/consumables', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ serviceId: svc.id, productId: prod.id, qtyPerService: 2 }),
    });
    expect(mapRes.status).toBe(200);

    const custRes = await app.request('/api/v1/customers', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const customer = (await custRes.json()).customers[0];

    const posRes = await app.request('/api/v1/pos/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        branchId: branch1,
        barberId: barberFromB1.id,
        customerId: customer.id,
        items: [{ itemType: 'service', itemId: svc.id, qty: 1 }],
        paymentMethod: 'cash',
      }),
    });
    expect(posRes.status).toBe(201);

    const inv1AfterHpp = await app.request(`/api/v1/inventory?branchId=${branch1}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect((await inv1AfterHpp.json()).items.find((i: { id: string }) => i.id === prod.id).qtyOnHand).toBe(5);

    // 5. Cross-Branch Loyalty Redeem works globally on Enterprise
    const redeemRes = await app.request(`/api/v1/customers/${customer.id}/redeem-stamps`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ branchId: branch2, stampsToRedeem: 2 }),
    });
    expect(redeemRes.status).toBe(200);
    expect((await redeemRes.json()).scope).toBe('cross_branch');

    // 6. Custom Booking Domain + Caddy On-Demand TLS + Full Audit Export CSV
    const domRes = await app.request(`/api/v1/enterprise/branches/${branch1}/custom-domain`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ customDomain: 'booking.barberelite.com' }),
    });
    expect(domRes.status).toBe(200);

    const resolveDom = await app.request(
      '/api/v1/public/domain-resolve?host=booking.barberelite.com',
    );
    expect(resolveDom.status).toBe(200);
    expect((await resolveDom.json()).branchSlug).toBe('demo-kemang');

    const caddyCheck = await app.request(
      '/api/v1/public/caddy-allow-domain?domain=booking.barberelite.com',
    );
    expect(caddyCheck.status).toBe(200);

    const auditCsv = await app.request('/api/v1/audit/export', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(auditCsv.status).toBe(200);
    const csvBody = await auditCsv.text();
    expect(csvBody).toContain('Waktu,Role,Cabang,Aksi,Ringkasan');
    expect(csvBody).toContain('stock_transfer_received');
  });
});
