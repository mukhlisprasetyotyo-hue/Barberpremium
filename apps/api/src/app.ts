import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import type { AppDatabase } from './db/client.js';
import { getEnv } from './env.js';
import { AppError } from './lib/errors.js';
import type { AppEnvHono } from './middlewares/context.js';
import { approvalsRoutes, notificationsRoutes } from './modules/approvals/routes.js';
import { attendanceRoutes, barberPortalRoutes } from './modules/attendance/routes.js';
import { auditRoutes } from './modules/audit/routes.js';
import { authRoutes, superAdminAuthRoutes } from './modules/auth/routes.js';
import { barbersRoutes } from './modules/barbers/routes.js';
import { billingRoutes } from './modules/billing/routes.js';
import { bookingsRoutes, publicRoutes } from './modules/bookings/routes.js';
import { branchesRoutes } from './modules/branches/routes.js';
import { customersRoutes } from './modules/customers/routes.js';
import { enterpriseRoutes } from './modules/enterprise/routes.js';
import { expensesRoutes } from './modules/expenses/routes.js';
import { inventoryRoutes } from './modules/inventory/routes.js';
import { packagesRoutes } from './modules/packages/routes.js';
import { payrollRoutes } from './modules/payroll/routes.js';
import { posRoutes } from './modules/pos/routes.js';
import { productsRoutes } from './modules/products/routes.js';
import { reportsRoutes } from './modules/reports/routes.js';
import { servicesRoutes } from './modules/services/routes.js';
import { shiftsRoutes } from './modules/shifts/routes.js';
import { superAdminRoutes } from './modules/superadmin/routes.js';
import { usersRoutes } from './modules/users/routes.js';
import { realtimeRoutes } from './realtime/routes.js';

export function createApp(db: AppDatabase) {
  const app = new Hono<AppEnvHono>();
  const env = getEnv();

  const allowedOrigins = env.CORS_ORIGIN.split(',').map((o) => o.trim());

  app.use('*', secureHeaders());
  app.use(
    '/api/*',
    cors({
      origin: (origin) => {
        if (!origin) return allowedOrigins[0] ?? '*';
        if (env.NODE_ENV !== 'production') return origin;
        return allowedOrigins.includes(origin) ? origin : allowedOrigins[0];
      },
      allowHeaders: ['Authorization', 'Content-Type', 'X-Branch-Id'],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      credentials: true,
    }),
  );

  // Inject database instance into Hono request context
  app.use('*', async (c, next) => {
    c.set('db', db);
    await next();
  });

  app.get('/api/v1/health', (c) => {
    return c.json({
      ok: true,
      service: 'barbersuite-premium-api',
      version: '3.0.0-enterprise-complete',
      timestamp: new Date().toISOString(),
    });
  });

  app.route('/api/v1/public', publicRoutes);
  app.route('/api/v1/auth', authRoutes);
  app.route('/api/v1/billing', billingRoutes);
  app.route('/api/v1/branches', branchesRoutes);
  app.route('/api/v1/users', usersRoutes);
  app.route('/api/v1/services', servicesRoutes);
  app.route('/api/v1/products', productsRoutes);
  app.route('/api/v1/inventory', inventoryRoutes);
  app.route('/api/v1/packages', packagesRoutes);
  app.route('/api/v1/barbers', barbersRoutes);
  app.route('/api/v1/barber-portal', barberPortalRoutes);
  app.route('/api/v1/attendance', attendanceRoutes);
  app.route('/api/v1/bookings', bookingsRoutes);
  app.route('/api/v1/customers', customersRoutes);
  app.route('/api/v1/shifts', shiftsRoutes);
  app.route('/api/v1/pos', posRoutes);
  app.route('/api/v1/expenses', expensesRoutes);
  app.route('/api/v1/payroll', payrollRoutes);
  app.route('/api/v1/reports', reportsRoutes);
  app.route('/api/v1/approvals', approvalsRoutes);
  app.route('/api/v1/notifications', notificationsRoutes);
  app.route('/api/v1/audit', auditRoutes);
  app.route('/api/v1/enterprise', enterpriseRoutes);
  app.route('/api/v1/realtime', realtimeRoutes);
  app.route('/api/v1/superadmin/auth', superAdminAuthRoutes);
  app.route('/api/v1/superadmin', superAdminRoutes);

  app.notFound((c) => {
    return c.json(
      {
        error: {
          code: 'NOT_FOUND',
          message: `Endpoint ${c.req.method} ${c.req.path} tidak ditemukan.`,
        },
      },
      404,
    );
  });

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json(
        {
          error: {
            code: err.code,
            message: err.message,
            ...(err.details ? { details: err.details } : {}),
          },
        },
        err.status,
      );
    }

    console.error('[API Error]', err);
    return c.json(
      {
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Terjadi kesalahan internal pada server.',
        },
      },
      500,
    );
  });

  return app;
}
