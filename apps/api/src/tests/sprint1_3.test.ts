import crypto from 'node:crypto';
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

describe('Sprint 1.3 — Multi-Branch, Users/RBAC, Services (+ Price Override), Barbers, Customers & .bms Import', () => {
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

  it('manages branches, custom branding & QRIS static display, plus enforces branch quota on Basic plan', async () => {
    const reg = await app.request('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brandName: 'Klasik Barber Group',
        ownerName: 'Hadi',
        ownerPhone: '081211122233',
        email: 'hadi@klasikgroup.id',
        password: 'PasswordKuat123!',
      }),
    });
    const { tokens, tenant, branches: initBranches } = await reg.json();
    const token = tokens.accessToken as string;
    const branch1Id = initBranches[0].id as string;

    // Update branch1 with Custom Receipt Branding + QRIS static checkbox
    const patchRes = await app.request(`/api/v1/branches/${branch1Id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        receiptHeader: 'KLASIK BARBER PUSAT',
        receiptFooter: 'Follow IG @klasikbarber',
        qrisImagePath: 'data:image/png;base64,iVBORw0KGgo=',
        showQrisOnPos: true,
      }),
    });
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json();
    expect(patched.branch.showQrisOnPos).toBe(true);
    expect(patched.branch.receiptHeader).toBe('KLASIK BARBER PUSAT');

    // Create 2nd branch (allowed on Trial Bisnis plan)
    const createRes = await app.request('/api/v1/branches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Cabang BSD', address: 'Ruko BSD City' }),
    });
    expect(createRes.status).toBe(201);

    // Move tenant to Basic (max 1 branch) -> creating 3rd branch blocked with 403 QUOTA_EXCEEDED
    const [basicPlan] = await db.select().from(plans).where(eq(plans.code, 'basic')).limit(1);
    await db
      .update(subscriptions)
      .set({ planId: basicPlan.id, status: 'active', currentPeriodEnd: new Date(Date.now() + 86400000) })
      .where(eq(subscriptions.tenantId, tenant.id));

    const blockedBranch = await app.request('/api/v1/branches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Cabang Ketiga' }),
    });
    expect(blockedBranch.status).toBe(403);
    expect((await blockedBranch.json()).error.code).toBe('QUOTA_EXCEEDED');
  });

  it('creates staff users with RBAC + feature gate, and supports 1-click staff password reset', async () => {
    const demoLogin = await app.request('/api/v1/auth/demo-login', { method: 'POST' });
    const { tokens, branches: demoBranches } = await demoLogin.json();
    const ownerToken = tokens.accessToken as string;
    const branchId = demoBranches[0].id as string;

    // Create branch_manager on Bisnis plan
    const createMgr = await app.request('/api/v1/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        name: 'Kepala Cabang Kemang',
        email: 'manager.kemang@barbersuite.id',
        phone: '081244455566',
        password: 'PasswordMgr123!',
        baseRole: 'branch_manager',
        branchIds: [branchId],
      }),
    });
    expect(createMgr.status).toBe(201);
    const mgrId = (await createMgr.json()).user.id as string;

    // 1-click reset staff password
    const resetRes = await app.request(`/api/v1/users/${mgrId}/reset-password`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(resetRes.status).toBe(200);
    const { temporaryPassword } = await resetRes.json();
    expect(temporaryPassword).toMatch(/^STF-/);

    // Manager can login with the new temporary password
    const mgrLogin = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'manager.kemang@barbersuite.id',
        password: temporaryPassword,
      }),
    });
    expect(mgrLogin.status).toBe(200);
    expect((await mgrLogin.json()).branches).toHaveLength(1);
  });

  it('supports services with branch price override, barbers, customers bulk import, >30d follow-up, and .bms migration import', async () => {
    const demoLogin = await app.request('/api/v1/auth/demo-login', { method: 'POST' });
    const { tokens, branches: demoBranches } = await demoLogin.json();
    const token = tokens.accessToken as string;
    const branch1 = demoBranches[0].id as string;
    const branch2 = demoBranches[1].id as string;

    // Create service + override price on branch2
    const svcRes = await app.request('/api/v1/services', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Hair Spa Premium', defaultPrice: 75000, durationMinutes: 40 }),
    });
    expect(svcRes.status).toBe(201);
    const svcId = (await svcRes.json()).service.id as string;

    const ovRes = await app.request(`/api/v1/services/${svcId}/branch-price`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ branchId: branch2, priceOverride: 90000, isActive: true }),
    });
    expect(ovRes.status).toBe(200);

    // Fetch services for branch2 -> effectivePrice is 90000
    const listB2 = await app.request(`/api/v1/services?branchId=${branch2}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const svcB2 = (await listB2.json()).services.find((s: { id: string }) => s.id === svcId);
    expect(svcB2.effectivePrice).toBe(90000);

    // Create barber
    const barberRes = await app.request('/api/v1/barbers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        homeBranchId: branch1,
        name: 'Mas Bagus',
        phone: '081377788899',
        commissionType: 'percent',
        commissionValue: 45,
        baseSalary: 1400000,
      }),
    });
    expect(barberRes.status).toBe(201);

    // Customers >30 days inactive filter returns seeded inactive customers with WA URL
    const inactiveRes = await app.request('/api/v1/customers?inactiveDays=30', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(inactiveRes.status).toBe(200);
    const inactiveData = await inactiveRes.json();
    expect(inactiveData.customers.length).toBeGreaterThanOrEqual(2);
    expect(inactiveData.customers[0].followupWhatsappUrl).toContain('https://wa.me/62');

    // Bulk import customers with duplicate phone deduplication
    const bulkRes = await app.request('/api/v1/customers/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        branchId: branch1,
        customers: [
          { name: 'Agus Baru', phone: '081200011122', notes: 'Potong pendek' },
          { name: 'Agus Duplikat', phone: '6281200011122' },
        ],
      }),
    });
    expect(bulkRes.status).toBe(200);
    const bulkData = await bulkRes.json();
    expect(bulkData.imported).toBe(1);
    expect(bulkData.skippedDuplicates).toBe(1);

    // Import .bms backup file with SHA-256 checksum verification
    const bmsData = {
      services: [{ name: 'Cukur Anak BMS', price: 30000, duration_minutes: 20 }],
      barbers: [{ name: 'Barber Migrasi BMS', phone: '081233344455', commission_type: 'percent', commission_value: 35, base_salary: 1000000 }],
      customers: [{ name: 'Pelanggan BMS', phone: '081299900011', notes: 'Dari versi offline', stamp_balance: 3 }],
    };
    const checksum = crypto.createHash('sha256').update(JSON.stringify(bmsData)).digest('hex');

    const bmsRes = await app.request(`/api/v1/branches/${branch1}/import-bms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        meta: { app: 'barber-suite', appVersion: '4.3.0', schemaVersion: 3, checksum },
        data: bmsData,
      }),
    });
    expect(bmsRes.status).toBe(200);
    const bmsResult = await bmsRes.json();
    expect(bmsResult.summary.importedServices).toBe(1);
    expect(bmsResult.summary.importedBarbers).toBe(1);
    expect(bmsResult.summary.importedCustomers).toBe(1);
  });
});
