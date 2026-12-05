import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import type { AppDatabase } from '../db/client.js';
import * as schema from '../db/schema/index.js';
import { branches, plans, subscriptions } from '../db/schema/index.js';
import { ensureCoreSchema } from '../db/schemaSql.js';
import { seedCoreData } from '../db/seed.js';
import { signAccessToken } from '../lib/jwt.js';
import {
  authMiddleware,
  branchScopeMiddleware,
  featureGateMiddleware,
  quotaCheckMiddleware,
  rbacMiddleware,
  subscriptionGuardMiddleware,
  tenantContextMiddleware,
} from '../middlewares/guards.js';

describe('Sprint 1.1 — Core PostgreSQL Schema, Auth & Security Middlewares', () => {
  let pglite: PGlite;
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    pglite = new PGlite();
    db = drizzlePglite(pglite, { schema }) as unknown as AppDatabase;
    await ensureCoreSchema(db);
    await seedCoreData(db);
    // Run seed a second time to verify idempotency
    await seedCoreData(db);

    app = createApp(db);

    // Mount synthetic protected endpoints to test the full middleware chain end-to-end
    app.post(
      '/api/v1/_test/online-booking',
      authMiddleware,
      tenantContextMiddleware,
      subscriptionGuardMiddleware,
      featureGateMiddleware('online_booking'),
      (c) => c.json({ ok: true }),
    );

    app.post(
      '/api/v1/_test/create-branch',
      authMiddleware,
      tenantContextMiddleware,
      subscriptionGuardMiddleware,
      rbacMiddleware('branches.write'),
      quotaCheckMiddleware('branches'),
      (c) => c.json({ ok: true }),
    );

    app.get(
      '/api/v1/_test/branches/:branchId/summary',
      authMiddleware,
      tenantContextMiddleware,
      subscriptionGuardMiddleware,
      branchScopeMiddleware('branchId'),
      (c) => c.json({ ok: true, branchId: c.req.param('branchId') }),
    );

    app.post(
      '/api/v1/_test/branches/:branchId/action',
      authMiddleware,
      tenantContextMiddleware,
      subscriptionGuardMiddleware,
      branchScopeMiddleware('branchId'),
      (c) => c.json({ ok: true }),
    );
  });

  afterAll(async () => {
    await pglite.close();
  });

  it('returns health status and seeded 3 canonical plans', async () => {
    const res = await app.request('/api/v1/health');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);

    const allPlans = await db.select().from(plans);
    expect(allPlans.map((p) => p.code).sort()).toEqual(['basic', 'business', 'enterprise']);
  });

  it('registers a new tenant with 14-day Business Trial, logs in, rotates refresh token, and logs out', async () => {
    const regRes = await app.request('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brandName: 'Raja Cukur Premium',
        branchName: 'Cabang Menteng',
        ownerName: 'Budi Santoso',
        ownerPhone: '081234567890',
        email: 'owner@rajacukur.id',
        password: 'PasswordKuat123!',
      }),
    });

    expect(regRes.status).toBe(201);
    const regData = await regRes.json();
    expect(regData.subscription.status).toBe('trial');
    expect(regData.subscription.planCode).toBe('business');
    expect(regData.branches).toHaveLength(1);
    expect(regData.tokens.accessToken).toBeTruthy();

    // /auth/me returns full context
    const meRes = await app.request('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${regData.tokens.accessToken}` },
    });
    expect(meRes.status).toBe(200);
    const meData = await meRes.json();
    expect(meData.tenant.name).toBe('Raja Cukur Premium');
    expect(meData.subscription.features.online_booking).toBe(true);
    expect(meData.subscription.features.custom_receipt_branding).toBe(true);

    // Refresh token rotation works and invalidates previous token
    const refreshRes = await app.request('/api/v1/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: regData.tokens.refreshToken }),
    });
    expect(refreshRes.status).toBe(200);
    const refreshData = await refreshRes.json();
    expect(refreshData.tokens.refreshToken).not.toBe(regData.tokens.refreshToken);

    const replayRes = await app.request('/api/v1/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: regData.tokens.refreshToken }),
    });
    expect(replayRes.status).toBe(401);

    // Logout revokes new refresh token
    await app.request('/api/v1/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: refreshData.tokens.refreshToken }),
    });
    const afterLogout = await app.request('/api/v1/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: refreshData.tokens.refreshToken }),
    });
    expect(afterLogout.status).toBe(401);
  });

  it('supports 1-click Demo Sandbox login and Super Admin login', async () => {
    const demoRes = await app.request('/api/v1/auth/demo-login', { method: 'POST' });
    expect(demoRes.status).toBe(200);
    const demoData = await demoRes.json();
    expect(demoData.branches).toHaveLength(2);

    const saRes = await app.request('/api/v1/superadmin/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@barbersuite.id',
        password: 'AdminBarberSuite#2026',
      }),
    });
    expect(saRes.status).toBe(200);
    const saData = await saRes.json();
    expect(saData.accessToken).toBeTruthy();
  });

  it('supports forgot-password and reset-password confirmation', async () => {
    const forgotRes = await app.request('/api/v1/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@rajacukur.id' }),
    });
    expect(forgotRes.status).toBe(200);
    const { devResetToken } = await forgotRes.json();
    expect(devResetToken).toBeTruthy();

    const resetRes = await app.request('/api/v1/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: devResetToken, newPassword: 'NewPassword#2026' }),
    });
    expect(resetRes.status).toBe(200);

    const loginRes = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@rajacukur.id', password: 'NewPassword#2026' }),
    });
    expect(loginRes.status).toBe(200);
  });

  it('enforces feature gate, branch quota, subscription suspend, impersonation read-only, and strict cross-tenant isolation', async () => {
    // Register Tenant B
    const regB = await app.request('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brandName: 'Barber Basic Solo',
        ownerName: 'Andi Solo',
        ownerPhone: '081987654321',
        email: 'andi@barbersolo.id',
        password: 'PasswordKuat123!',
      }),
    });
    const dataB = await regB.json();
    const tokenB = dataB.tokens.accessToken as string;
    const tenantBId = dataB.tenant.id as string;
    const branchBId = dataB.branches[0].id as string;

    // Login Demo (Tenant A) to verify cross-tenant isolation
    const demoRes = await app.request('/api/v1/auth/demo-login', { method: 'POST' });
    const demoData = await demoRes.json();
    const demoToken = demoData.tokens.accessToken as string;

    // Cross-tenant isolation: Demo tenant CANNOT access Tenant B's branch
    const crossTenantRes = await app.request(`/api/v1/_test/branches/${branchBId}/summary`, {
      headers: { Authorization: `Bearer ${demoToken}` },
    });
    expect(crossTenantRes.status).toBe(404);

    // Move Tenant B to Basic plan (max_branches: 1, online_booking: false)
    const [basicPlan] = await db.select().from(plans).where(eq(plans.code, 'basic')).limit(1);
    await db
      .update(subscriptions)
      .set({ planId: basicPlan.id, status: 'active', currentPeriodEnd: new Date(Date.now() + 86400000) })
      .where(eq(subscriptions.tenantId, tenantBId));

    // Feature gate blocks online_booking on Basic plan
    const featRes = await app.request('/api/v1/_test/online-booking', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(featRes.status).toBe(403);
    expect((await featRes.json()).error.code).toBe('FEATURE_UPGRADE_REQUIRED');

    // Quota guard blocks creating a 2nd branch on Basic plan (already has 1)
    const quotaRes = await app.request('/api/v1/_test/create-branch', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(quotaRes.status).toBe(403);
    expect((await quotaRes.json()).error.code).toBe('QUOTA_EXCEEDED');

    // Soft-lock archived branch allows GET but blocks POST
    await db
      .update(branches)
      .set({ isArchivedByPlan: true })
      .where(eq(branches.id, branchBId));

    const archivedGet = await app.request(`/api/v1/_test/branches/${branchBId}/summary`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(archivedGet.status).toBe(200);

    const archivedPost = await app.request(`/api/v1/_test/branches/${branchBId}/action`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(archivedPost.status).toBe(403);
    expect((await archivedPost.json()).error.code).toBe('BRANCH_ARCHIVED_BY_PLAN');

    // Unarchive branch, then test suspended subscription: GET allowed, POST blocked with 402
    await db
      .update(branches)
      .set({ isArchivedByPlan: false })
      .where(eq(branches.id, branchBId));
    await db
      .update(subscriptions)
      .set({ status: 'suspended' })
      .where(eq(subscriptions.tenantId, tenantBId));

    const suspendedGet = await app.request(`/api/v1/_test/branches/${branchBId}/summary`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(suspendedGet.status).toBe(200);

    const suspendedPost = await app.request(`/api/v1/_test/branches/${branchBId}/action`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(suspendedPost.status).toBe(402);
    expect((await suspendedPost.json()).error.code).toBe('SUBSCRIPTION_SUSPENDED');

    // Impersonation token is strictly read-only even on active tenant
    const impersonationToken = await signAccessToken({
      sub: demoData.user.id,
      tenantId: demoData.user.tenantId,
      baseRole: 'owner',
      isImpersonating: true,
      impersonatedByAdminId: '00000000-0000-0000-0000-000000000001',
    });

    const impGet = await app.request(`/api/v1/_test/branches/${demoData.branches[0].id}/summary`, {
      headers: { Authorization: `Bearer ${impersonationToken}` },
    });
    expect(impGet.status).toBe(200);

    const impPost = await app.request(`/api/v1/_test/branches/${demoData.branches[0].id}/action`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${impersonationToken}` },
    });
    expect(impPost.status).toBe(403);
    expect((await impPost.json()).error.code).toBe('IMPERSONATION_READ_ONLY');
  });
});
