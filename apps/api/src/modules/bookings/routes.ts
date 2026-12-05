import {
  normalizePhone,
  publicCreateBookingSchema,
  updateBookingStatusSchema,
  walkInQueueSchema,
} from '@barbersuite/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  barbers,
  bookings,
  branchServicePrices,
  branches,
  notifications,
  plans,
  services,
  subscriptions,
  tenants,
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
import { publishTenantEvent } from '../../realtime/hub.js';

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

// Simple in-memory IP rate limiter for anti-spam public booking (max 15 requests / 10 min per IP)
const ipBookingHits = new Map<string, number[]>();
const IP_WINDOW_MS = 10 * 60 * 1000;
const IP_MAX_HITS = 15;

function checkPublicBookingRateLimit(ip: string): void {
  const now = Date.now();
  const hits = (ipBookingHits.get(ip) ?? []).filter((ts) => now - ts < IP_WINDOW_MS);
  if (hits.length >= IP_MAX_HITS) {
    throw new AppError(
      429,
      'RATE_LIMITED',
      'Terlalu banyak permintaan booking dari perangkat Anda. Coba lagi beberapa menit lagi.',
    );
  }
  hits.push(now);
  ipBookingHits.set(ip, hits);
}

async function resolvePublicBranch(db: AppEnvHono['Variables']['db'], slug: string) {
  const rows = await db
    .select({
      branch: branches,
      tenant: tenants,
      subscription: subscriptions,
      plan: plans,
    })
    .from(branches)
    .innerJoin(tenants, eq(tenants.id, branches.tenantId))
    .innerJoin(subscriptions, eq(subscriptions.tenantId, tenants.id))
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(and(eq(branches.slug, slug), eq(branches.isDeleted, false), eq(branches.isActive, true)))
    .limit(1);

  return rows[0] ?? null;
}

// 1. Public Online Booking & TV Queue Display (`/api/v1/public`)
export const publicRoutes = new Hono<AppEnvHono>();

publicRoutes.get('/book/:slug', async (c) => {
  const db = c.get('db');
  const slug = c.req.param('slug');
  const date = c.req.query('date') ?? todayStr();

  const resolved = await resolvePublicBranch(db, slug);
  if (!resolved) {
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'Halaman booking cabang tidak ditemukan.');
  }
  if (!resolved.plan.featuresJson.online_booking || resolved.branch.isArchivedByPlan) {
    throw new AppError(
      403,
      'ONLINE_BOOKING_UNAVAILABLE',
      'Fitur Online Booking belum aktif untuk cabang ini.',
    );
  }

  const svcRows = await db
    .select()
    .from(services)
    .where(
      and(
        eq(services.tenantId, resolved.tenant.id),
        eq(services.isDeleted, false),
        eq(services.isActive, true),
      ),
    )
    .orderBy(asc(services.name));

  const overrides = await db
    .select()
    .from(branchServicePrices)
    .where(eq(branchServicePrices.branchId, resolved.branch.id));
  const ovMap = new Map(overrides.map((o) => [o.serviceId, o.priceOverride]));

  const barberRows = await db
    .select({ id: barbers.id, name: barbers.name })
    .from(barbers)
    .where(
      and(
        eq(barbers.tenantId, resolved.tenant.id),
        eq(barbers.homeBranchId, resolved.branch.id),
        eq(barbers.isDeleted, false),
        eq(barbers.isActive, true),
      ),
    )
    .orderBy(asc(barbers.name));

  const existingBookings = await db
    .select({ slotTime: bookings.slotTime, barberId: bookings.barberId, status: bookings.status })
    .from(bookings)
    .where(
      and(
        eq(bookings.branchId, resolved.branch.id),
        eq(bookings.bookingDate, date),
        inArray(bookings.status, ['booked', 'checked_in', 'in_service']),
      ),
    );

  return c.json({
    brandName: resolved.tenant.name,
    branch: {
      id: resolved.branch.id,
      name: resolved.branch.name,
      slug: resolved.branch.slug,
      address: resolved.branch.address,
      phone: resolved.branch.phone,
      logoPath: resolved.branch.receiptLogoPath,
    },
    services: svcRows.map((s) => ({
      id: s.id,
      name: s.name,
      price: ovMap.get(s.id) ?? s.defaultPrice,
      durationMinutes: s.durationMinutes,
    })),
    barbers: barberRows,
    takenSlots: existingBookings,
    date,
  });
});

publicRoutes.post('/book/:slug', async (c) => {
  const ip = c.req.header('x-forwarded-for') ?? c.req.header('x-real-ip') ?? 'local';
  checkPublicBookingRateLimit(ip);

  const body = await c.req.json().catch(() => null);
  const parsed = publicCreateBookingSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data booking belum lengkap atau tidak valid.', {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  const db = c.get('db');
  const slug = c.req.param('slug');
  const input = parsed.data;

  const resolved = await resolvePublicBranch(db, slug);
  if (!resolved || !resolved.plan.featuresJson.online_booking || resolved.branch.isArchivedByPlan) {
    throw new AppError(403, 'ONLINE_BOOKING_UNAVAILABLE', 'Online booking tidak tersedia.');
  }

  const normPhone = normalizePhone(input.customerPhone);
  if (!normPhone) {
    throw new AppError(400, 'INVALID_PHONE', 'Format nomor WhatsApp tidak valid.');
  }

  // Anti-spam: Max 2 active bookings per normalized phone per day
  const sameDayPhoneBookings = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(
      and(
        eq(bookings.branchId, resolved.branch.id),
        eq(bookings.bookingDate, input.bookingDate),
        eq(bookings.customerPhone, normPhone),
        inArray(bookings.status, ['booked', 'checked_in', 'in_service']),
      ),
    );

  if (sameDayPhoneBookings.length >= 2) {
    throw new AppError(
      429,
      'BOOKING_LIMIT_EXCEEDED',
      'Maksimal 2 booking aktif per nomor WhatsApp dalam satu hari.',
    );
  }

  const [svc] = await db
    .select()
    .from(services)
    .where(and(eq(services.id, input.serviceId), eq(services.tenantId, resolved.tenant.id)))
    .limit(1);
  if (!svc) throw new AppError(404, 'SERVICE_NOT_FOUND', 'Layanan tidak ditemukan.');

  let barberName: string | null = null;
  if (input.barberId) {
    const [b] = await db
      .select({ name: barbers.name })
      .from(barbers)
      .where(and(eq(barbers.id, input.barberId), eq(barbers.tenantId, resolved.tenant.id)))
      .limit(1);
    barberName = b?.name ?? null;
  }

  const existingDay = await db
    .select({ queueNumber: bookings.queueNumber })
    .from(bookings)
    .where(
      and(eq(bookings.branchId, resolved.branch.id), eq(bookings.bookingDate, input.bookingDate)),
    );
  const nextQueue =
    existingDay.reduce((max, r) => (r.queueNumber > max ? r.queueNumber : max), 0) + 1;
  const bookingCode = `BK-${resolved.branch.code}-${String(nextQueue).padStart(3, '0')}`;

  const [created] = await db.transaction(async (tx) => {
    const [bk] = await tx
      .insert(bookings)
      .values({
        tenantId: resolved.tenant.id,
        branchId: resolved.branch.id,
        bookingCode,
        source: 'online',
        customerName: input.customerName,
        customerPhone: normPhone,
        barberId: input.barberId ?? null,
        barberName,
        serviceId: svc.id,
        serviceName: svc.name,
        bookingDate: input.bookingDate,
        slotTime: input.slotTime,
        queueNumber: nextQueue,
        status: 'booked',
        notes: input.notes ?? null,
      })
      .returning();

    const staff = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.tenantId, resolved.tenant.id), eq(users.isActive, true)));

    if (staff.length > 0) {
      await tx.insert(notifications).values(
        staff.slice(0, 5).map((u) => ({
          tenantId: resolved.tenant.id,
          branchId: resolved.branch.id,
          recipientUserId: u.id,
          type: 'new_booking',
          title: `Booking Online Baru (${bookingCode})`,
          body: `${input.customerName} memesan ${svc.name} pada ${input.bookingDate} jam ${input.slotTime}.`,
          entityUrl: '/queue',
        })),
      );
    }

    return [bk];
  });

  publishTenantEvent(resolved.tenant.id, {
    type: 'queue_update',
    branchId: resolved.branch.id,
    payload: { bookingId: created.id, queueNumber: created.queueNumber, status: created.status },
  });

  return c.json({ booking: created }, 201);
});

publicRoutes.get('/tv/:slug', async (c) => {
  const db = c.get('db');
  const slug = c.req.param('slug');
  const today = todayStr();

  const resolved = await resolvePublicBranch(db, slug);
  if (!resolved) {
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'Layar antrean TV tidak ditemukan.');
  }
  if (!resolved.plan.featuresJson.tv_queue_display) {
    throw new AppError(403, 'TV_DISPLAY_UNAVAILABLE', 'Layar Antrean TV belum aktif untuk cabang ini.');
  }

  const rows = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.branchId, resolved.branch.id), eq(bookings.bookingDate, today)))
    .orderBy(asc(bookings.queueNumber));

  return c.json({
    brandName: resolved.tenant.name,
    branchName: resolved.branch.name,
    date: today,
    nowServing: rows.filter((r) => r.status === 'in_service'),
    waitingList: rows.filter((r) => r.status === 'checked_in' || r.status === 'booked'),
    completedCount: rows.filter((r) => r.status === 'done').length,
  });
});

// Resolve Enterprise Custom Domain -> branch slug (for white-label booking)
publicRoutes.get('/domain-resolve', async (c) => {
  const db = c.get('db');
  const host = (c.req.query('host') ?? '').trim().toLowerCase();
  if (!host) throw new AppError(400, 'HOST_REQUIRED', 'Parameter host diperlukan.');

  const rows = await db
    .select({ branch: branches, plan: plans })
    .from(branches)
    .innerJoin(tenants, eq(tenants.id, branches.tenantId))
    .innerJoin(subscriptions, eq(subscriptions.tenantId, tenants.id))
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(and(eq(branches.customDomain, host), eq(branches.isDeleted, false)))
    .limit(1);

  const match = rows[0];
  if (!match || !match.plan.featuresJson.custom_booking_domain) {
    throw new AppError(404, 'DOMAIN_NOT_FOUND', 'Custom domain tidak terdaftar.');
  }

  return c.json({
    host,
    branchSlug: match.branch.slug,
    branchName: match.branch.name,
  });
});

// Caddy On-Demand TLS verification endpoint
publicRoutes.get('/caddy-allow-domain', async (c) => {
  const db = c.get('db');
  const domain = (c.req.query('domain') ?? '').trim().toLowerCase();
  if (!domain) return c.text('missing domain', 400);

  const rows = await db
    .select({ id: branches.id, features: plans.featuresJson })
    .from(branches)
    .innerJoin(tenants, eq(tenants.id, branches.tenantId))
    .innerJoin(subscriptions, eq(subscriptions.tenantId, tenants.id))
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(and(eq(branches.customDomain, domain), eq(branches.isDeleted, false)))
    .limit(1);

  if (rows[0]?.features.custom_booking_domain) {
    return c.text('ok', 200);
  }
  return c.text('forbidden', 403);
});

// 2. Authenticated Queue Management (`/api/v1/bookings`)
export const bookingsRoutes = new Hono<AppEnvHono>();

bookingsRoutes.use('*', authMiddleware, tenantContextMiddleware, subscriptionGuardMiddleware);

bookingsRoutes.get('/', rbacMiddleware('pos.operate'), async (c) => {
  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const branchId = c.req.query('branchId') ?? c.req.header('X-Branch-Id');
  const date = c.req.query('date') ?? todayStr();

  const conditions = [
    eq(bookings.tenantId, tenantCtx.tenantId),
    eq(bookings.bookingDate, date),
  ];
  if (branchId) conditions.push(eq(bookings.branchId, branchId));

  const rows = await db
    .select()
    .from(bookings)
    .where(and(...conditions))
    .orderBy(asc(bookings.queueNumber));

  return c.json({ bookings: rows, date });
});

bookingsRoutes.post(
  '/walk-in',
  rbacMiddleware('pos.operate'),
  featureGateMiddleware('tv_queue_display'),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = walkInQueueSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Data antrean walk-in tidak valid.');
    }

    const db = c.get('db');
    const tenantCtx = c.get('tenantCtx')!;
    const input = parsed.data;
    const today = todayStr();

    const [branch] = await db
      .select()
      .from(branches)
      .where(and(eq(branches.id, input.branchId), eq(branches.tenantId, tenantCtx.tenantId)))
      .limit(1);
    if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');

    let serviceName: string | null = null;
    if (input.serviceId) {
      const [s] = await db
        .select({ name: services.name })
        .from(services)
        .where(eq(services.id, input.serviceId))
        .limit(1);
      serviceName = s?.name ?? null;
    }

    let barberName: string | null = null;
    if (input.barberId) {
      const [b] = await db
        .select({ name: barbers.name })
        .from(barbers)
        .where(eq(barbers.id, input.barberId))
        .limit(1);
      barberName = b?.name ?? null;
    }

    const existing = await db
      .select({ queueNumber: bookings.queueNumber })
      .from(bookings)
      .where(and(eq(bookings.branchId, branch.id), eq(bookings.bookingDate, today)));
    const nextQueue =
      existing.reduce((max, r) => (r.queueNumber > max ? r.queueNumber : max), 0) + 1;
    const nowTime = new Date().toTimeString().slice(0, 5);

    const [created] = await db
      .insert(bookings)
      .values({
        tenantId: tenantCtx.tenantId,
        branchId: branch.id,
        bookingCode: `WI-${branch.code}-${String(nextQueue).padStart(3, '0')}`,
        source: 'walk_in',
        customerName: input.customerName,
        customerPhone: input.customerPhone ? normalizePhone(input.customerPhone) : null,
        barberId: input.barberId ?? null,
        barberName,
        serviceId: input.serviceId ?? null,
        serviceName,
        bookingDate: today,
        slotTime: nowTime,
        queueNumber: nextQueue,
        status: 'checked_in',
        notes: input.notes ?? null,
      })
      .returning();

    publishTenantEvent(tenantCtx.tenantId, {
      type: 'queue_update',
      branchId: branch.id,
      payload: { bookingId: created.id, queueNumber: created.queueNumber, status: created.status },
    });

    return c.json({ booking: created }, 201);
  },
);

bookingsRoutes.patch('/:bookingId/status', rbacMiddleware('pos.operate'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = updateBookingStatusSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Status antrean tidak valid.');
  }

  const db = c.get('db');
  const tenantCtx = c.get('tenantCtx')!;
  const bookingId = c.req.param('bookingId');

  const [updated] = await db
    .update(bookings)
    .set({ status: parsed.data.status, updatedAt: new Date() })
    .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, tenantCtx.tenantId)))
    .returning();

  if (!updated) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Antrean tidak ditemukan.');

  publishTenantEvent(tenantCtx.tenantId, {
    type: 'queue_update',
    branchId: updated.branchId,
    payload: { bookingId: updated.id, queueNumber: updated.queueNumber, status: updated.status },
  });

  return c.json({ booking: updated });
});
