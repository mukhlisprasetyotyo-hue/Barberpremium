import {
  calculateDistanceMeters,
  clockInAttendanceSchema,
  clockOutAttendanceSchema,
} from '@barbersuite/shared';
import { and, desc, eq, gte, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  barberAdjustments,
  barberAttendances,
  barbers,
  bookings,
  branches,
  transactions,
  users,
} from '../../db/schema/index.js';
import { AppError } from '../../lib/errors.js';
import type { AppEnvHono } from '../../middlewares/context.js';
import {
  authMiddleware,
  featureGateMiddleware,
  rbacMiddleware,
  subscriptionGuardMiddleware,
  tenantContextMiddleware,
} from '../../middlewares/guards.js';

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function monthStartStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

// 1. Barber Self-Service Portal (`/api/v1/barber-portal`)
export const barberPortalRoutes = new Hono<AppEnvHono>();

barberPortalRoutes.use(
  '*',
  authMiddleware,
  tenantContextMiddleware,
  subscriptionGuardMiddleware,
  featureGateMiddleware('barber_portal'),
);

async function resolveBarberForUser(
  db: AppEnvHono['Variables']['db'],
  tenantId: string,
  userId: string,
) {
  const [u] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, userId), eq(users.tenantId, tenantId)))
    .limit(1);

  if (!u?.barberId) {
    throw new AppError(
      400,
      'BARBER_PROFILE_UNLINKED',
      'Akun Anda belum ditautkan ke profil Barber. Minta Owner menautkan profil barber Anda.',
    );
  }

  const [barber] = await db
    .select()
    .from(barbers)
    .where(and(eq(barbers.id, u.barberId), eq(barbers.tenantId, tenantId)))
    .limit(1);

  if (!barber) {
    throw new AppError(404, 'BARBER_NOT_FOUND', 'Profil barber tidak ditemukan.');
  }

  return barber;
}

barberPortalRoutes.get('/me', async (c) => {
  const db = c.get('db');
  const authUser = c.get('authUser')!;
  const tenantCtx = c.get('tenantCtx')!;

  const barber = await resolveBarberForUser(db, tenantCtx.tenantId, authUser.userId);
  const today = todayStr();
  const monthStart = monthStartStr();

  const [homeBranch] = await db
    .select()
    .from(branches)
    .where(eq(branches.id, barber.homeBranchId))
    .limit(1);

  const monthTrx = await db
    .select({
      trxDate: transactions.trxDate,
      total: transactions.total,
      commission: transactions.barberCommissionAmount,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.tenantId, tenantCtx.tenantId),
        eq(transactions.barberId, barber.id),
        eq(transactions.status, 'completed'),
        gte(transactions.trxDate, monthStart),
      ),
    );

  const unpaidAdj = await db
    .select()
    .from(barberAdjustments)
    .where(
      and(
        eq(barberAdjustments.tenantId, tenantCtx.tenantId),
        eq(barberAdjustments.barberId, barber.id),
        eq(barberAdjustments.approvalStatus, 'approved'),
        isNull(barberAdjustments.settlementId),
      ),
    );

  const todayQueue = await db
    .select()
    .from(bookings)
    .where(
      and(
        eq(bookings.tenantId, tenantCtx.tenantId),
        eq(bookings.barberId, barber.id),
        eq(bookings.bookingDate, today),
      ),
    );

  const [todayAttendance] = await db
    .select()
    .from(barberAttendances)
    .where(
      and(
        eq(barberAttendances.tenantId, tenantCtx.tenantId),
        eq(barberAttendances.barberId, barber.id),
        eq(barberAttendances.attendanceDate, today),
      ),
    )
    .orderBy(desc(barberAttendances.clockInAt))
    .limit(1);

  const todayTrx = monthTrx.filter((t) => t.trxDate === today);
  const kasbonTotal = unpaidAdj
    .filter((a) => a.type === 'kasbon')
    .reduce((s, a) => s + a.amount, 0);
  const bonusTotal = unpaidAdj
    .filter((a) => a.type === 'bonus' || a.type === 'tip')
    .reduce((s, a) => s + a.amount, 0);

  return c.json({
    barber: {
      id: barber.id,
      name: barber.name,
      homeBranchId: barber.homeBranchId,
      branchName: homeBranch?.name ?? '-',
      baseSalary: barber.baseSalary,
      commissionType: barber.commissionType,
      commissionValue: barber.commissionValue,
    },
    stats: {
      todayTrxCount: todayTrx.length,
      todayCommission: todayTrx.reduce((s, t) => s + t.commission, 0),
      monthTrxCount: monthTrx.length,
      monthCommission: monthTrx.reduce((s, t) => s + t.commission, 0),
      unpaidKasbon: kasbonTotal,
      unpaidBonusTip: bonusTotal,
    },
    todayAttendance: todayAttendance ?? null,
    todayQueue,
  });
});

// Clock-In with Selfie + GPS Geofencing (Bisnis & Enterprise)
barberPortalRoutes.post(
  '/clock-in',
  featureGateMiddleware('barber_gps_attendance'),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = clockInAttendanceSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Data koordinat GPS absensi tidak valid.');
    }

    const db = c.get('db');
    const authUser = c.get('authUser')!;
    const tenantCtx = c.get('tenantCtx')!;
    const input = parsed.data;

    const barber = await resolveBarberForUser(db, tenantCtx.tenantId, authUser.userId);
    const [branch] = await db
      .select()
      .from(branches)
      .where(and(eq(branches.id, input.branchId), eq(branches.tenantId, tenantCtx.tenantId)))
      .limit(1);
    if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');

    let distanceMeters: number | null = null;
    let status: 'present' | 'out_of_range' = 'present';
    if (branch.latitude != null && branch.longitude != null) {
      distanceMeters = calculateDistanceMeters(
        input.latitude,
        input.longitude,
        branch.latitude,
        branch.longitude,
      );
      if (distanceMeters > branch.geofenceRadiusMeters) {
        status = 'out_of_range';
      }
    }

    const [created] = await db
      .insert(barberAttendances)
      .values({
        tenantId: tenantCtx.tenantId,
        branchId: branch.id,
        barberId: barber.id,
        attendanceDate: todayStr(),
        clockInLat: input.latitude,
        clockInLng: input.longitude,
        clockInDistanceM: distanceMeters,
        clockInPhotoPath: input.photoDataUrl ?? null,
        status,
      })
      .returning();

    return c.json(
      {
        attendance: created,
        withinGeofence: status !== 'out_of_range',
        geofenceRadiusMeters: branch.geofenceRadiusMeters,
      },
      201,
    );
  },
);

// Clock-Out
barberPortalRoutes.post(
  '/clock-out',
  featureGateMiddleware('barber_gps_attendance'),
  async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const parsed = clockOutAttendanceSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Data clock-out tidak valid.');
    }

    const db = c.get('db');
    const authUser = c.get('authUser')!;
    const tenantCtx = c.get('tenantCtx')!;
    const barber = await resolveBarberForUser(db, tenantCtx.tenantId, authUser.userId);

    const [openAtt] = await db
      .select()
      .from(barberAttendances)
      .where(
        and(
          eq(barberAttendances.tenantId, tenantCtx.tenantId),
          eq(barberAttendances.barberId, barber.id),
          isNull(barberAttendances.clockOutAt),
        ),
      )
      .orderBy(desc(barberAttendances.clockInAt))
      .limit(1);

    if (!openAtt) {
      throw new AppError(400, 'NO_ACTIVE_CLOCK_IN', 'Belum ada absensi masuk (clock-in) hari ini.');
    }

    const [updated] = await db
      .update(barberAttendances)
      .set({
        clockOutAt: new Date(),
        clockOutPhotoPath: parsed.data.photoDataUrl ?? null,
      })
      .where(eq(barberAttendances.id, openAtt.id))
      .returning();

    return c.json({ attendance: updated });
  },
);

// 2. Owner / Branch Manager Attendance Monitoring (`/api/v1/attendance`)
export const attendanceRoutes = new Hono<AppEnvHono>();

attendanceRoutes.use(
  '*',
  authMiddleware,
  tenantContextMiddleware,
  subscriptionGuardMiddleware,
  featureGateMiddleware('barber_gps_attendance'),
);

attendanceRoutes.get('/', rbacMiddleware('barbers.read'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const branchId = c.req.query('branchId');
  const date = c.req.query('date');

  const conditions = [eq(barberAttendances.tenantId, tenantCtx.tenantId)];
  if (branchId) conditions.push(eq(barberAttendances.branchId, branchId));
  if (date) conditions.push(eq(barberAttendances.attendanceDate, date));

  const rows = await db
    .select({
      att: barberAttendances,
      barberName: barbers.name,
      branchName: branches.name,
    })
    .from(barberAttendances)
    .innerJoin(barbers, eq(barbers.id, barberAttendances.barberId))
    .innerJoin(branches, eq(branches.id, barberAttendances.branchId))
    .where(and(...conditions))
    .orderBy(desc(barberAttendances.clockInAt))
    .limit(100);

  return c.json({
    attendances: rows.map((r) => ({
      ...r.att,
      barberName: r.barberName,
      branchName: r.branchName,
    })),
    selfieRetentionDays: 30,
  });
});
