import { createUserSchema, normalizePhone, updateUserSchema } from '@barbersuite/shared';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  auditLogs,
  branches,
  refreshTokens,
  userBranchRoles,
  users,
} from '../../db/schema/index.js';
import { AppError } from '../../lib/errors.js';
import { generateOpaqueToken, hashPassword } from '../../lib/password.js';
import type { AppEnvHono } from '../../middlewares/context.js';
import {
  authMiddleware,
  quotaCheckMiddleware,
  rbacMiddleware,
  subscriptionGuardMiddleware,
  tenantContextMiddleware,
} from '../../middlewares/guards.js';

export const usersRoutes = new Hono<AppEnvHono>();

usersRoutes.use('*', authMiddleware, tenantContextMiddleware, subscriptionGuardMiddleware);

// 1. List users in tenant with branch assignments
usersRoutes.get('/', rbacMiddleware('users.read'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;

  const tenantUsers = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      phone: users.phone,
      baseRole: users.baseRole,
      isActive: users.isActive,
      isArchivedByPlan: users.isArchivedByPlan,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.tenantId, tenantCtx.tenantId))
    .orderBy(asc(users.createdAt));

  const roles = await db
    .select({
      userId: userBranchRoles.userId,
      branchId: userBranchRoles.branchId,
      role: userBranchRoles.role,
      branchName: branches.name,
      branchCode: branches.code,
    })
    .from(userBranchRoles)
    .leftJoin(branches, eq(branches.id, userBranchRoles.branchId))
    .where(eq(userBranchRoles.tenantId, tenantCtx.tenantId));

  const roleMap = new Map<string, Array<{ branchId: string | null; branchName: string | null; role: string }>>();
  for (const r of roles) {
    const arr = roleMap.get(r.userId) ?? [];
    arr.push({ branchId: r.branchId, branchName: r.branchName, role: r.role });
    roleMap.set(r.userId, arr);
  }

  return c.json({
    users: tenantUsers.map((u) => ({
      ...u,
      assignments: roleMap.get(u.id) ?? [],
    })),
    quota: {
      activeCount: tenantUsers.filter((u) => u.isActive && !u.isArchivedByPlan).length,
      maxUsers: tenantCtx.subscription.effectiveLimits.max_users,
    },
  });
});

// 2. Create user (enforces user quota + plan feature gate for branch_manager / barber portal)
usersRoutes.post(
  '/',
  rbacMiddleware('users.write'),
  quotaCheckMiddleware('users'),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = createUserSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Data pengguna baru belum valid.', {
        issues: parsed.error.flatten().fieldErrors,
      });
    }

    const db = c.get('db');
    const authUser = c.get('authUser')!;
    const tenantCtx = c.get('tenantCtx')!;
    const input = parsed.data;

    if (input.baseRole === 'branch_manager' && !tenantCtx.subscription.features.branch_manager_role) {
      throw new AppError(
        403,
        'FEATURE_UPGRADE_REQUIRED',
        'Role Kepala Cabang / Manager tersedia mulai paket Bisnis. Silakan upgrade paket Anda.',
      );
    }

    if (input.baseRole === 'barber' && !tenantCtx.subscription.features.barber_portal) {
      throw new AppError(
        403,
        'FEATURE_UPGRADE_REQUIRED',
        'Akun Portal Mandiri Barber tersedia mulai paket Bisnis. Silakan upgrade paket Anda.',
      );
    }

    if (authUser.baseRole === 'branch_manager' && input.baseRole === 'branch_manager') {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Hanya Owner yang dapat menambahkan Kepala Cabang baru.',
      );
    }

    const existingEmail = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);
    if (existingEmail.length > 0) {
      throw new AppError(409, 'EMAIL_EXISTS', 'Email tersebut sudah digunakan oleh akun lain.');
    }

    // Verify all assigned branches belong to this tenant
    const validBranches = await db
      .select({ id: branches.id })
      .from(branches)
      .where(
        and(
          eq(branches.tenantId, tenantCtx.tenantId),
          eq(branches.isDeleted, false),
          inArray(branches.id, input.branchIds),
        ),
      );
    if (validBranches.length !== input.branchIds.length) {
      throw new AppError(400, 'INVALID_BRANCH', 'Satu atau lebih cabang penugasan tidak valid.');
    }

    const passwordHash = await hashPassword(input.password);

    const created = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          tenantId: tenantCtx.tenantId,
          name: input.name,
          email: input.email,
          phone: input.phone ? normalizePhone(input.phone) : null,
          passwordHash,
          baseRole: input.baseRole,
          barberId: input.barberId ?? null,
          isActive: true,
        })
        .returning();

      await tx.insert(userBranchRoles).values(
        input.branchIds.map((branchId) => ({
          tenantId: tenantCtx.tenantId,
          userId: user.id,
          branchId,
          role: input.baseRole,
        })),
      );

      await tx.insert(auditLogs).values({
        tenantId: tenantCtx.tenantId,
        actorUserId: authUser.userId,
        actorRole: authUser.baseRole,
        action: 'user_created',
        entityType: 'user',
        entityId: user.id,
        summary: `User baru ${user.name} (${user.email}) dengan role ${user.baseRole} ditambahkan.`,
      });

      return user;
    });

    return c.json(
      {
        user: {
          id: created.id,
          name: created.name,
          email: created.email,
          phone: created.phone,
          baseRole: created.baseRole,
          isActive: created.isActive,
        },
      },
      201,
    );
  },
);

// 3. Update staff user
usersRoutes.patch('/:userId', rbacMiddleware('users.write'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data update user tidak valid.');
  }

  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const userId = c.req.param('userId');
  const input = parsed.data;

  const [target] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, userId), eq(users.tenantId, tenantCtx.tenantId)))
    .limit(1);

  if (!target) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User tidak ditemukan.');
  }

  if (target.baseRole === 'owner' && input.isActive === false) {
    throw new AppError(400, 'CANNOT_DISABLE_OWNER', 'Akun Owner utama tidak dapat dinonaktifkan.');
  }

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        name: input.name ?? target.name,
        phone:
          input.phone !== undefined
            ? input.phone
              ? normalizePhone(input.phone)
              : null
            : target.phone,
        baseRole: target.baseRole === 'owner' ? 'owner' : (input.baseRole ?? target.baseRole),
        isActive: input.isActive !== undefined ? input.isActive : target.isActive,
        updatedAt: new Date(),
      })
      .where(and(eq(users.id, userId), eq(users.tenantId, tenantCtx.tenantId)));

    if (input.branchIds && target.baseRole !== 'owner') {
      const validBranches = await tx
        .select({ id: branches.id })
        .from(branches)
        .where(
          and(
            eq(branches.tenantId, tenantCtx.tenantId),
            eq(branches.isDeleted, false),
            inArray(branches.id, input.branchIds),
          ),
        );
      if (validBranches.length !== input.branchIds.length) {
        throw new AppError(400, 'INVALID_BRANCH', 'Cabang penugasan tidak valid.');
      }

      await tx
        .delete(userBranchRoles)
        .where(and(eq(userBranchRoles.tenantId, tenantCtx.tenantId), eq(userBranchRoles.userId, userId)));

      await tx.insert(userBranchRoles).values(
        input.branchIds.map((branchId) => ({
          tenantId: tenantCtx.tenantId,
          userId,
          branchId,
          role: input.baseRole ?? target.baseRole,
        })),
      );
    }
  });

  return c.json({ ok: true });
});

// 4. 1-Click Staff Password Reset by Owner / Branch Manager
usersRoutes.post('/:userId/reset-password', rbacMiddleware('users.write'), async (c) => {
  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;
  const userId = c.req.param('userId');

  const [target] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, userId), eq(users.tenantId, tenantCtx.tenantId)))
    .limit(1);

  if (!target) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User tidak ditemukan.');
  }

  if (target.baseRole === 'owner' && authUser.userId !== target.id) {
    throw new AppError(403, 'FORBIDDEN', 'Tidak dapat mereset password Owner.');
  }

  const temporaryPassword = `STF-${generateOpaqueToken(4).toUpperCase()}`;
  const passwordHash = await hashPassword(temporaryPassword);
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ passwordHash, updatedAt: now })
      .where(eq(users.id, target.id));

    await tx
      .update(refreshTokens)
      .set({ revokedAt: now })
      .where(and(eq(refreshTokens.userId, target.id), isNull(refreshTokens.revokedAt)));

    await tx.insert(auditLogs).values({
      tenantId: tenantCtx.tenantId,
      actorUserId: authUser.userId,
      actorRole: authUser.baseRole,
      action: 'staff_password_reset',
      entityType: 'user',
      entityId: target.id,
      summary: `Password staf ${target.name} (${target.email}) direset oleh ${authUser.baseRole}.`,
    });
  });

  return c.json({
    ok: true,
    email: target.email,
    temporaryPassword,
  });
});
