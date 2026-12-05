import {
  type BaseRole,
  forgotPasswordSchema,
  generateBranchCode,
  loginSchema,
  normalizePhone,
  refreshTokenSchema,
  registerTenantSchema,
  resetPasswordConfirmSchema,
  slugify,
  superAdminLoginSchema,
} from '@barbersuite/shared';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDatabase } from '../../db/client.js';
import {
  auditLogs,
  branches,
  passwordResetTokens,
  plans,
  platformAdmins,
  refreshTokens,
  subscriptions,
  tenants,
  userBranchRoles,
  users,
} from '../../db/schema/index.js';
import { DEMO_OWNER_EMAIL } from '../../db/seed.js';
import { getEnv } from '../../env.js';
import { AppError } from '../../lib/errors.js';
import { signAccessToken, signSuperAdminToken } from '../../lib/jwt.js';
import {
  generateOpaqueToken,
  hashOpaqueToken,
  hashPassword,
  verifyPassword,
} from '../../lib/password.js';
import type { AppEnvHono } from '../../middlewares/context.js';
import {
  authMiddleware,
  computeEffectiveSubscriptionStatus,
  tenantContextMiddleware,
} from '../../middlewares/guards.js';

const REFRESH_TOKEN_DAYS = 30;
const TRIAL_DAYS = 14;
const PASSWORD_RESET_MINUTES = 60;

async function issueUserSessionTokens(
  db: AppDatabase,
  user: { id: string; tenantId: string; baseRole: string },
  deviceInfo?: string,
) {
  const accessToken = await signAccessToken({
    sub: user.id,
    tenantId: user.tenantId,
    baseRole: user.baseRole as BaseRole,
  });

  const refreshToken = generateOpaqueToken(36);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000);

  await db.insert(refreshTokens).values({
    userId: user.id,
    tokenHash: hashOpaqueToken(refreshToken),
    deviceInfo: deviceInfo ?? null,
    expiresAt,
  });

  return { accessToken, refreshToken, expiresAt: expiresAt.toISOString() };
}

async function getAccessibleBranches(
  db: AppDatabase,
  tenantId: string,
  userId: string,
  baseRole: string,
) {
  if (baseRole === 'owner') {
    return db
      .select()
      .from(branches)
      .where(and(eq(branches.tenantId, tenantId), eq(branches.isDeleted, false)));
  }

  const rows = await db
    .select({ branch: branches })
    .from(userBranchRoles)
    .innerJoin(branches, eq(branches.id, userBranchRoles.branchId))
    .where(
      and(
        eq(userBranchRoles.tenantId, tenantId),
        eq(userBranchRoles.userId, userId),
        eq(branches.isDeleted, false),
      ),
    );

  return rows.map((r) => r.branch);
}

async function generateUniqueSlug(
  db: AppDatabase,
  table: 'tenants' | 'branches',
  baseName: string,
): Promise<string> {
  const base = slugify(baseName, table === 'tenants' ? 'barbershop' : 'cabang');
  for (let i = 0; i < 10; i++) {
    const candidate = i === 0 ? base : `${base}-${Math.floor(1000 + Math.random() * 9000)}`;
    const existing =
      table === 'tenants'
        ? await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, candidate)).limit(1)
        : await db
            .select({ id: branches.id })
            .from(branches)
            .where(eq(branches.slug, candidate))
            .limit(1);
    if (existing.length === 0) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export const authRoutes = new Hono<AppEnvHono>();

// 1. Register Tenant baru + Cabang pertama + Owner + Free Trial 14 Hari (fitur Bisnis)
authRoutes.post('/register', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = registerTenantSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data pendaftaran belum valid.', {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  const input = parsed.data;
  const normalizedPhone = normalizePhone(input.ownerPhone);
  if (!normalizedPhone) {
    throw new AppError(400, 'INVALID_PHONE', 'Format nomor WhatsApp tidak valid.');
  }

  const db = c.get('db');

  const existingUser = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, input.email))
    .limit(1);

  if (existingUser.length > 0) {
    throw new AppError(409, 'EMAIL_EXISTS', 'Email ini sudah terdaftar. Silakan login.');
  }

  const [trialPlan] = await db.select().from(plans).where(eq(plans.code, 'business')).limit(1);
  if (!trialPlan) {
    throw new AppError(500, 'PLAN_SEED_MISSING', 'Konfigurasi paket belum tersedia di server.');
  }

  const tenantSlug = await generateUniqueSlug(db, 'tenants', input.brandName);
  const firstBranchName = input.branchName?.trim() || `${input.brandName} — Pusat`;
  const branchSlug = await generateUniqueSlug(db, 'branches', firstBranchName);
  const passwordHash = await hashPassword(input.password);
  const now = new Date();
  const trialEndsAt = new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);

  const created = await db.transaction(async (tx) => {
    const [tenant] = await tx
      .insert(tenants)
      .values({
        name: input.brandName,
        slug: tenantSlug,
        ownerName: input.ownerName,
        ownerPhone: normalizedPhone,
        ownerEmail: input.email,
        receiptBrandingJson: {
          tagline: input.brandName,
          defaultFooter: 'Terima kasih telah berkunjung!',
        },
      })
      .returning();

    const [subscription] = await tx
      .insert(subscriptions)
      .values({
        tenantId: tenant.id,
        planId: trialPlan.id,
        status: 'trial',
        billingCycle: 'monthly',
        addonBranchesCount: 0,
        trialEndsAt,
        currentPeriodStart: now,
        currentPeriodEnd: trialEndsAt,
      })
      .returning();

    const [branch] = await tx
      .insert(branches)
      .values({
        tenantId: tenant.id,
        code: generateBranchCode(firstBranchName, 1),
        name: firstBranchName,
        slug: branchSlug,
        phone: normalizedPhone,
        receiptHeader: input.brandName.toUpperCase(),
        receiptFooter: 'Terima kasih telah berkunjung!',
      })
      .returning();

    const [owner] = await tx
      .insert(users)
      .values({
        tenantId: tenant.id,
        name: input.ownerName,
        email: input.email,
        phone: normalizedPhone,
        passwordHash,
        baseRole: 'owner',
        isActive: true,
        lastLoginAt: now,
      })
      .returning();

    await tx.insert(userBranchRoles).values({
      tenantId: tenant.id,
      userId: owner.id,
      branchId: null,
      role: 'owner',
    });

    await tx.insert(auditLogs).values({
      tenantId: tenant.id,
      branchId: branch.id,
      actorUserId: owner.id,
      actorRole: 'owner',
      action: 'tenant_register',
      entityType: 'tenant',
      entityId: tenant.id,
      summary: `Tenant ${tenant.name} terdaftar dengan Free Trial ${TRIAL_DAYS} hari (Paket ${trialPlan.name}).`,
    });

    return { tenant, subscription, branch, owner };
  });

  const tokens = await issueUserSessionTokens(db, created.owner, c.req.header('User-Agent'));

  return c.json(
    {
      tokens,
      user: {
        id: created.owner.id,
        name: created.owner.name,
        email: created.owner.email,
        phone: created.owner.phone,
        baseRole: created.owner.baseRole,
      },
      tenant: {
        id: created.tenant.id,
        name: created.tenant.name,
        slug: created.tenant.slug,
        isDemo: created.tenant.isDemo,
      },
      subscription: {
        status: computeEffectiveSubscriptionStatus(created.subscription),
        planCode: trialPlan.code,
        planName: trialPlan.name,
        trialEndsAt: trialEndsAt.toISOString(),
      },
      branches: [created.branch],
    },
    201,
  );
});

// 2. Login User Tenant
authRoutes.post('/login', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Email dan password wajib diisi dengan benar.');
  }

  const db = c.get('db');
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.email, parsed.data.email))
    .limit(1);

  if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email atau password salah.');
  }

  if (!user.isActive || user.isArchivedByPlan) {
    throw new AppError(
      403,
      'USER_INACTIVE',
      'Akun Anda sedang dinonaktifkan. Hubungi Owner atau Kepala Cabang.',
    );
  }

  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));

  const tokens = await issueUserSessionTokens(db, user, c.req.header('User-Agent'));
  const accessibleBranches = await getAccessibleBranches(db, user.tenantId, user.id, user.baseRole);

  return c.json({
    tokens,
    user: {
      id: user.id,
      tenantId: user.tenantId,
      name: user.name,
      email: user.email,
      phone: user.phone,
      baseRole: user.baseRole,
    },
    branches: accessibleBranches,
  });
});

// 3. Login Demo Sandbox 1-Klik (Owner / Kasir / Barber) — no password shipped to the client
const DEMO_ROLE_EMAILS: Record<'owner' | 'cashier' | 'barber', string> = {
  owner: DEMO_OWNER_EMAIL,
  cashier: 'kasir.demo@barbersuite.id',
  barber: 'roni.barber@barbersuite.id',
};

authRoutes.post('/demo-login', async (c) => {
  const db = c.get('db');
  const body = (await c.req.json().catch(() => null)) as { role?: unknown } | null;
  const requestedRole =
    body && typeof body.role === 'string' && body.role in DEMO_ROLE_EMAILS
      ? (body.role as keyof typeof DEMO_ROLE_EMAILS)
      : 'owner';

  const [demoUser] = await db
    .select()
    .from(users)
    .where(eq(users.email, DEMO_ROLE_EMAILS[requestedRole]))
    .limit(1);

  if (!demoUser) {
    throw new AppError(
      404,
      'DEMO_UNAVAILABLE',
      'Akun Demo Sandbox belum disiapkan di server. Jalankan seed terlebih dahulu.',
    );
  }

  // Safety: only ever issue sessions for users that belong to a demo tenant.
  const [demoTenant] = await db
    .select({ isDemo: tenants.isDemo })
    .from(tenants)
    .where(eq(tenants.id, demoUser.tenantId))
    .limit(1);
  if (!demoTenant?.isDemo) {
    throw new AppError(403, 'DEMO_UNAVAILABLE', 'Akun demo tidak tersedia.');
  }

  const tokens = await issueUserSessionTokens(db, demoUser, 'demo-sandbox');
  const accessibleBranches = await getAccessibleBranches(
    db,
    demoUser.tenantId,
    demoUser.id,
    demoUser.baseRole,
  );

  return c.json({
    tokens,
    user: {
      id: demoUser.id,
      tenantId: demoUser.tenantId,
      name: demoUser.name,
      email: demoUser.email,
      phone: demoUser.phone,
      baseRole: demoUser.baseRole,
    },
    branches: accessibleBranches,
  });
});

// 4. Refresh Token (with rotation)
authRoutes.post('/refresh', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = refreshTokenSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Refresh token tidak valid.');
  }

  const db = c.get('db');
  const tokenHash = hashOpaqueToken(parsed.data.refreshToken);
  const now = new Date();

  const [existing] = await db
    .select()
    .from(refreshTokens)
    .where(
      and(
        eq(refreshTokens.tokenHash, tokenHash),
        isNull(refreshTokens.revokedAt),
        gt(refreshTokens.expiresAt, now),
      ),
    )
    .limit(1);

  if (!existing) {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token tidak valid atau kedaluwarsa.');
  }

  const [user] = await db.select().from(users).where(eq(users.id, existing.userId)).limit(1);
  if (!user || !user.isActive || user.isArchivedByPlan) {
    throw new AppError(401, 'USER_INACTIVE', 'Akun tidak aktif.');
  }

  await db
    .update(refreshTokens)
    .set({ revokedAt: now })
    .where(eq(refreshTokens.id, existing.id));

  const tokens = await issueUserSessionTokens(db, user, existing.deviceInfo ?? undefined);

  return c.json({ tokens });
});

// 5. Logout (revoke refresh token)
authRoutes.post('/logout', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = refreshTokenSchema.safeParse(body);
  if (parsed.success) {
    const db = c.get('db');
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(refreshTokens.tokenHash, hashOpaqueToken(parsed.data.refreshToken)));
  }
  return c.json({ ok: true });
});

// 6. Profil saya + Konteks Tenant, Langganan, Kuota, Fitur & Cabang yang bisa diakses
authRoutes.get('/me', authMiddleware, tenantContextMiddleware, async (c) => {
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const db = c.get('db');

  const [user] = await db
    .select({
      id: users.id,
      tenantId: users.tenantId,
      name: users.name,
      email: users.email,
      phone: users.phone,
      baseRole: users.baseRole,
      barberId: users.barberId,
      lastLoginAt: users.lastLoginAt,
    })
    .from(users)
    .where(and(eq(users.id, authUser.userId), eq(users.tenantId, tenantCtx.tenantId)))
    .limit(1);

  if (!user) {
    throw new AppError(401, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan.');
  }

  const accessibleBranches = await getAccessibleBranches(
    db,
    tenantCtx.tenantId,
    user.id,
    user.baseRole,
  );

  return c.json({
    user,
    impersonation: authUser.isImpersonating
      ? { active: true, adminId: authUser.impersonatedByAdminId }
      : { active: false },
    tenant: {
      id: tenantCtx.tenantId,
      name: tenantCtx.name,
      slug: tenantCtx.slug,
      isDemo: tenantCtx.isDemo,
    },
    subscription: tenantCtx.subscription,
    branches: accessibleBranches,
  });
});

// 7. Forgot Password (Owner / User)
authRoutes.post('/forgot-password', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = forgotPasswordSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Format email tidak valid.');
  }

  const db = c.get('db');
  const [user] = await db
    .select({ id: users.id, email: users.email, isActive: users.isActive })
    .from(users)
    .where(eq(users.email, parsed.data.email))
    .limit(1);

  let devResetToken: string | undefined;

  if (user && user.isActive) {
    const rawToken = generateOpaqueToken(24);
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_MINUTES * 60 * 1000);
    await db.insert(passwordResetTokens).values({
      userId: user.id,
      tokenHash: hashOpaqueToken(rawToken),
      expiresAt,
    });

    const env = getEnv();
    if (env.NODE_ENV !== 'production') {
      devResetToken = rawToken;
    }
  }

  return c.json({
    ok: true,
    message:
      'Jika email terdaftar, instruksi reset password telah dikirim. Anda juga dapat menghubungi Super Admin via WhatsApp.',
    ...(devResetToken ? { devResetToken } : {}),
  });
});

// 8. Reset Password Confirm
authRoutes.post('/reset-password', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = resetPasswordConfirmSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Token atau password baru belum valid.');
  }

  const db = c.get('db');
  const now = new Date();
  const [resetRow] = await db
    .select()
    .from(passwordResetTokens)
    .where(
      and(
        eq(passwordResetTokens.tokenHash, hashOpaqueToken(parsed.data.token)),
        isNull(passwordResetTokens.usedAt),
        gt(passwordResetTokens.expiresAt, now),
      ),
    )
    .limit(1);

  if (!resetRow) {
    throw new AppError(400, 'INVALID_RESET_TOKEN', 'Token reset password tidak valid atau kadaluarsa.');
  }

  const newHash = await hashPassword(parsed.data.newPassword);

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ passwordHash: newHash, updatedAt: now })
      .where(eq(users.id, resetRow.userId));

    await tx
      .update(passwordResetTokens)
      .set({ usedAt: now })
      .where(eq(passwordResetTokens.id, resetRow.id));

    await tx
      .update(refreshTokens)
      .set({ revokedAt: now })
      .where(and(eq(refreshTokens.userId, resetRow.userId), isNull(refreshTokens.revokedAt)));
  });

  return c.json({ ok: true, message: 'Password berhasil diperbarui. Silakan login kembali.' });
});

// 9. Super Admin Login
export const superAdminAuthRoutes = new Hono<AppEnvHono>();

superAdminAuthRoutes.post('/login', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = superAdminLoginSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Email dan password Super Admin wajib diisi.');
  }

  const db = c.get('db');
  const [admin] = await db
    .select()
    .from(platformAdmins)
    .where(eq(platformAdmins.email, parsed.data.email))
    .limit(1);

  if (!admin || !admin.isActive || !(await verifyPassword(parsed.data.password, admin.passwordHash))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email atau password Super Admin salah.');
  }

  const accessToken = await signSuperAdminToken({ sub: admin.id, email: admin.email });

  return c.json({
    accessToken,
    admin: {
      id: admin.id,
      name: admin.name,
      email: admin.email,
    },
  });
});
